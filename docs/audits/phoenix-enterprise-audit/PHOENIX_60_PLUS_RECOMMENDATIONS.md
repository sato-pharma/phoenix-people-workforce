# Phoenix — recommendation register

**Audit date:** 13 November 2026 · **Baseline:** `origin/main` at `10e3a1486a6d7422940c555ad0ef7d1c05f6a118` ·
read-only; nothing was changed.

**87 distinct recommendations** in the sixteen categories the brief names. Each answers one or more
findings in `PHOENIX_AUDIT_FIX_BACKLOG.md`, or is marked as a design proposal where it answers no defect.
The count is what the evidence supports: where several findings share one cause they are answered by one
recommendation, and no recommendation was split to raise the number.

## 1. Summary

| # | Category | Recommendations | IDs | P0 | P1 | P2 | P3 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | System Architecture | 6 | REC-001 to REC-006 | 0 | 1 | 5 | 0 |
| 2 | Module Organization | 5 | REC-007 to REC-011 | 0 | 0 | 5 | 0 |
| 3 | Navigation and Information Architecture | 7 | REC-012 to REC-018 | 0 | 1 | 6 | 0 |
| 4 | UI/UX | 8 | REC-019 to REC-026 | 0 | 2 | 5 | 1 |
| 5 | Cross-Module Integration | 5 | REC-027 to REC-031 | 0 | 2 | 3 | 0 |
| 6 | Business Process Optimization | 4 | REC-032 to REC-035 | 0 | 0 | 3 | 1 |
| 7 | Database Architecture | 6 | REC-036 to REC-041 | 1 | 4 | 1 | 0 |
| 8 | Performance | 5 | REC-042 to REC-046 | 0 | 1 | 4 | 0 |
| 9 | Reliability | 4 | REC-047 to REC-050 | 1 | 1 | 2 | 0 |
| 10 | Security and Permissions | 9 | REC-051 to REC-059 | 1 | 3 | 4 | 1 |
| 11 | Code Quality and Maintainability | 5 | REC-060 to REC-064 | 0 | 1 | 4 | 0 |
| 12 | Reporting and Analytics | 5 | REC-065 to REC-069 | 0 | 1 | 3 | 1 |
| 13 | Mobile Experience | 4 | REC-070 to REC-073 | 0 | 0 | 2 | 2 |
| 14 | Automation Opportunities | 4 | REC-074 to REC-077 | 0 | 0 | 4 | 0 |
| 15 | Testing and Quality Assurance | 5 | REC-078 to REC-082 | 0 | 1 | 3 | 1 |
| 16 | Scalability and Future Readiness | 5 | REC-083 to REC-087 | 0 | 1 | 1 | 3 |
| | **Total** | **87** | | **3** | **19** | **55** | **10** |

| Measure | Split |
| --- | --- |
| Classification | Confirmed 65 · Proposed 9 · Validation Required 13 (19 November; at the audit: Confirmed 62 · Proposed 8 · Validation Required 17) |
| Risk of making the change | Low 54 · Medium 33 · High 0 |
| Complexity | Low 25 · Medium 44 · High 18 |
| Findings answered | 214 of 215 (19 November; 210 of 211 at the audit); the one not answered is a positive record that needs no action (section 5) |

**What the three classifications mean.** *Confirmed* — the current state was read in code or in the
production database and at least one finding it answers is verified; the Confidence line of each record
names any that is not. *Proposed* — a design proposal that answers no
defect; it is offered for a decision. *Validation Required* — no finding it answers is
verified yet; the first step of the recommendation is to measure or ask, and the rest depends on the answer.

## 2. How priority was set

| Priority | Meaning |
| --- | --- |
| P0 | Money, access or recovery is exposed today, and nothing on screen would show the failure. Decide now. |
| P1 | A confirmed gap in money, people, access or patient-safety data, or a change other work depends on. First two waves. |
| P2 | A confirmed weakness with a bounded effect. Planned work. |
| P3 | Tidying, or a point not yet confirmed. Done when the area is next touched. |

A recommendation carries the highest priority of the findings it answers. A finding's priority follows its
severity (High to P1, Medium to P2, Low to P3) except for the eleven below, which were raised one step
because of what they touch.

| Finding | Severity | Priority | Why it was raised | Answered by |
| --- | --- | --- | --- | --- |
| F-COM-003 | High | P0 | A person who has left may keep working mail access. | REC-052 |
| F-DB-011 | High | P0 | One bad bulk write can cost up to a day of work in every module. | REC-036 |
| F-PAY-002 | High | P0 | A held salary can be forgotten with no trace — a person is not paid what is owed. | REC-047 |
| F-COM-004 | Medium | P1 | A trusted company sender is open to every signed-in account. | REC-053 |
| F-DB-002 | Medium | P1 | It is dated: the first snapshot reaches its limit on 24 November 2026. | REC-040 |
| F-MKT-001 | Medium | P1 | The data concerned is patient safety data. | REC-051 |
| F-MKT-005 | Medium | P1 | A customer balance can be wrong when two people act at once. | REC-038 |
| F-PAY-003 | Medium | P1 | A decision that takes money from pay leaves no trace of the decision it replaced. | REC-039 |
| F-PAY-005 | Medium | P1 | A money decision can be left half-applied. | REC-038 |
| F-RCT-008 | Medium | P1 | A half-hired employee is found only when someone complains. | REC-027 |
| F-UXS-002 | Medium | P1 | Three of the sites are payroll actions that cannot be undone. | REC-020 |

## 3. How to read a record

Every record carries the same seventeen fields: ID, category, title, current state, evidence, problem,
proposed change, business value, user impact, technical impact, dependencies, risk, priority, complexity,
estimated effort, classification and acceptance criteria. Two more lines tie it to the other audit files:
the findings it answers and the follow-up session that would carry it out.

- **Evidence** names the finding and, where one line proves it, the file and line. The full evidence is in
  the finding's record in `PHOENIX_AUDIT_FIX_BACKLOG.md`.
- **Risk** is the risk of making the change, not of leaving things as they are.
- **Estimated effort** is engineering time for one person and is an estimate, not a quote.
- "Phone-width (web)" means the web application in a phone browser.

## 4. The register

### 1. System Architecture

#### REC-001 — Make it a tested rule that pages and route files never open the database themselves

- **Category:** System Architecture
- **Current state:** 34 files under `app/` call the database client directly, at 39 sites; the stated rule is that business logic lives in `src/lib/<domain>/`.
- **Evidence:** F-ENG-003; `modules/engineering.md` ENG-01; the count is from a search of `app/` for the client constructors.
- **Problem:** A query written in a page skips the domain's access check, its audit write and its tests, and has to be found again each time the table changes.
- **Proposed change:** Move the 39 call sites into functions of the owning domain folder, then add a test that fails when a file under `app/` imports the database client.
- **Business value:** One place to read how each table is used; fewer silent gaps in access and audit.
- **User impact:** No visible change.
- **Technical impact:** `app/**` (34 files), the owning folders under `src/lib/`, one new contract test.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 3 to 5 days
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** The new test is green with zero exemptions, and fails when one direct call is put back.
- **Findings answered:** F-ENG-003 · **Follow-up session:** S11 — Technical debt — file splits, layering, dead code

#### REC-002 — Stop domain code importing from the component layer

- **Category:** System Architecture
- **Current state:** 15 files under `src/lib/` import from `src/components/`.
- **Evidence:** F-ENG-002.
- **Problem:** Business rules cannot be run or tested without the interface code, and a screen change can break a calculation.
- **Proposed change:** Move the shared constants and types those 15 files need into the domain or a neutral folder; add a lint rule forbidding the import direction.
- **Business value:** Domain logic can be tested on its own and reused by exports, jobs and screens alike.
- **User impact:** No visible change.
- **Technical impact:** 15 files, one lint rule.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 2 to 3 days
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** The lint rule passes with no exemption.
- **Findings answered:** F-ENG-002, F-ENG-013 · **Follow-up session:** S11 — Technical debt — file splits, layering, dead code

#### REC-003 — Give each business area one owner folder, and let other areas read it only through that folder's functions

- **Category:** System Architecture
- **Current state:** Leave is read straight from its table by about forty files, each with its own list of statuses; other shared records are read the same way.
- **Evidence:** F-HR-007; `PHOENIX_MODULE_DEPENDENCY_MAP.md`, shared data ownership.
- **Problem:** A change to what counts as approved leave must be made in forty places; one missed place makes payroll, attendance and a dashboard disagree.
- **Proposed change:** For leave first, then employees, plans and customers: publish a small set of read functions from the owner folder, move the readers to them, and forbid direct table reads outside the owner by test.
- **Business value:** One definition of each business fact; deductions, attendance and reports stop drifting apart.
- **User impact:** No visible change; fewer disagreements between screens.
- **Technical impact:** `src/lib/vacation/` and its ~40 readers first; a per-table ownership test.
- **Dependencies:** REC-001.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 2 to 3 weeks for leave; the same again per further record
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** Outside the owner folder, no file names the leave table; a status added in one place changes every reader.
- **Findings answered:** F-HR-007, F-HR-018 · **Follow-up session:** S11 — Technical debt — file splits, layering, dead code

#### REC-004 — Split the largest files, one at a time, behind tests that prove unchanged behaviour

- **Category:** System Architecture
- **Current state:** 28 files are 3,000 lines or longer. The navigation config is 5,904 lines; the two marketing and direct-order services are 10,785 and 9,200 lines; the payroll run service is 3,536.
- **Evidence:** F-ENG-001, F-MKT-008, F-PAY-012, F-RCT-001, F-CRM-004, F-HR-016, F-SAL-007, F-COM-009, F-COM-018, F-CRM-013.
- **Problem:** A file this size cannot be reviewed or reasoned about safely; unrelated rules sit side by side and are changed together by accident.
- **Proposed change:** Split by responsibility (state changes, money rules, reads, exports, notifications), money and approval files first. Each split is its own change with behaviour tests written before the move.
- **Business value:** Safer changes to payroll, orders and marketing; faster review; fewer regressions.
- **User impact:** No visible change.
- **Technical impact:** The 28 files; their tests.
- **Dependencies:** REC-078 (behaviour tests first, because most tests today pin source text).
- **Risk:** Medium · **Priority:** P1 · **Complexity:** High · **Estimated effort:** 6 to 10 weeks in total, in slices of 2 to 4 days
- **Classification:** Confirmed
- **Confidence:** 11 of 12 findings answered are verified (F-COM-018 since 19 November). Not yet verified: F-RCT-014 (likely).
- **Acceptance criteria:** No file over 1,500 lines in the money and approval paths; every split merged with its behaviour tests green before and after.
- **Findings answered:** F-ENG-001, F-MKT-008, F-PAY-012, F-RCT-001, F-CRM-004, F-HR-016, F-SAL-007, F-COM-009, F-COM-018, F-CRM-013, F-CRM-014, F-RCT-014 · **Follow-up session:** S11 — Technical debt — file splits, layering, dead code

#### REC-005 — Put every state machine under the one workflow registry

- **Category:** System Architecture
- **Current state:** A database registry governs leave, coaching, marketing requests, expenses, resignations, contracts, offers, payroll batches and direct orders. Five transition tables live only in code, and marketing has three state machines with the registry guarding four actions.
- **Evidence:** F-NAV-013, F-NAV-012, F-MKT-007; `modules/navigation-shell.md`, section E.2.
- **Problem:** The Workflow Control map shows only part of the estate, so a stuck or illegal transition in the uncovered part is invisible to the person who governs workflows.
- **Proposed change:** Register weekly plans, employee plans and market awareness; make the remaining marketing and payroll transitions consult the registry; make the map list every registered machine.
- **Business value:** One place to see and govern every approval path.
- **User impact:** Super Admin, CEO and Finance see the whole picture in Workflow Control.
- **Technical impact:** `src/lib/workflow-control/`, the five code-only tables, `workflow_registry_modules` rows (a migration).
- **Dependencies:** None.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** 2 of 3 findings answered are verified. Not yet verified: F-NAV-012 (likely).
- **Acceptance criteria:** Every transition table in code has a registry entry; the map lists all of them; a test fails when a new table is added without one.
- **Findings answered:** F-NAV-013, F-NAV-012, F-MKT-007 · **Follow-up session:** S05 — Workflow and hand-off fixes

#### REC-006 — Retire superseded layers only through recorded decisions

- **Category:** System Architecture
- **Current state:** A retired vendor's sync layer, a frozen legacy import's write path, a publish route with no caller and an upload route with no caller are still in the code.
- **Evidence:** F-CRM-001, F-SAL-008, F-PAY-010, F-CRM-015, F-PLT-010, F-NAV-019, F-HR-017; decision records DR-01 to DR-11 in the preservation matrix.
- **Problem:** Dead paths are still reachable and must be kept correct, yet removing them without a decision risks losing something still used.
- **Proposed change:** For each candidate: log calls for one monthly cycle, put the result to the owner as a decision record, then remove or keep. Nothing is removed on a reading of the code alone.
- **Business value:** Less code to secure and maintain, with no accidental loss of a function.
- **User impact:** None expected; any affected link redirects.
- **Technical impact:** The files named in DR-01 to DR-11.
- **Dependencies:** Owner decisions.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 days per record after the decision
- **Classification:** Proposed
- **Confidence:** 6 of 7 findings answered are verified. Not yet verified: F-PAY-010 (likely). Refuted on 19 November, not counted: F-CRM-015.
- **Acceptance criteria:** Every record DR-01 to DR-11 is marked kept or retired with the owner's decision and date.
- **Findings answered:** F-CRM-001, F-SAL-008, F-PAY-010, F-CRM-015, F-PLT-010, F-NAV-019, F-HR-017, F-PAY-009 · **Follow-up session:** S11 — Technical debt — file splits, layering, dead code

### 2. Module Organization

#### REC-007 — Choose one plan store for the field force

- **Category:** Module Organization
- **Current state:** Two plan stores run side by side — the older weekly-planning tab and the Phoenix CRM plans — and eight or more modules read them.
- **Evidence:** F-CRM-008; modules CRM-04, CRM-05, CRM-13.
- **Problem:** A rep's plan can exist in one store and not the other; coverage, approvals and compliance read different sources.
- **Proposed change:** Decide the single store (decision record DR-02), point every reader at it through one read function, and keep the other read-only for history.
- **Business value:** Plans, coverage and compliance agree.
- **User impact:** Reps, field managers, SFE.
- **Technical impact:** `src/lib/weekly-planning/`, `src/lib/phoenix-crm/` plan files, their readers.
- **Dependencies:** Owner decision DR-02.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 2 to 3 weeks
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** Every plan reader goes through one function; a plan saved once appears on every screen that shows plans.
- **Findings answered:** F-CRM-008 · **Follow-up session:** S06 — Sales truth and data consistency

#### REC-008 — Give sales imports one front door

- **Category:** Module Organization
- **Current state:** Three import entry points write the same sales tables, so each money rule has to be wired three times.
- **Evidence:** F-SAL-003; modules SAL-01, SAL-17.
- **Problem:** A rule added to one door and missed on another produces different figures from the same file.
- **Proposed change:** Route all three through one import service that applies the rules once; keep the three screens.
- **Business value:** The same file always produces the same figures.
- **User impact:** The people who load sales files.
- **Technical impact:** `src/lib/sales/` import services and their routes.
- **Dependencies:** REC-069.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** One function applies the money rules; a test loads the same file through each screen and gets identical rows.
- **Findings answered:** F-SAL-003 · **Follow-up session:** S06 — Sales truth and data consistency

#### REC-009 — One customer master, with one name-matching function

- **Category:** Module Organization
- **Current state:** The customer master is spread over five folders with nine separate name-folding functions.
- **Evidence:** F-SAL-010; module SAL-13.
- **Problem:** Two screens can decide differently whether two customers are the same one.
- **Proposed change:** Keep one name-folding function and one customer read service; point Sales, Field Force, Marketing and Direct Orders at them.
- **Business value:** A customer is the same customer everywhere; fewer duplicates.
- **User impact:** Sales, marketing and order-desk users.
- **Technical impact:** The five folders named in SAL-13.
- **Dependencies:** None.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** 1 of 2 findings answered are verified. Not yet verified: F-MKT-011 (likely).
- **Acceptance criteria:** One exported matcher; a table of sample names gives the same answer from every caller.
- **Findings answered:** F-SAL-010, F-MKT-011 · **Follow-up session:** S06 — Sales truth and data consistency

#### REC-010 — Run probation on one data model

- **Category:** Module Organization
- **Current state:** Probation runs on two data models joined by a best-effort mirror.
- **Evidence:** F-HR-005; module HR-11.
- **Problem:** When the mirror misses, the tracker and the case disagree about where a person stands.
- **Proposed change:** Choose the case model as the record, turn the second into a view of it, and remove the mirror.
- **Business value:** One answer to "where is this person in probation".
- **User impact:** HR, managers, people on probation.
- **Technical impact:** `src/lib/probation/` and its tables (a migration).
- **Dependencies:** REC-038.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 2 weeks
- **Classification:** Confirmed
- **Confidence:** 1 of 2 findings answered are verified. Not yet verified: F-HR-024 (likely).
- **Acceptance criteria:** No mirror write remains; the tracker and the case read the same rows.
- **Findings answered:** F-HR-005, F-HR-024 · **Follow-up session:** S05 — Workflow and hand-off fixes

#### REC-011 — One comment-and-thread store

- **Category:** Module Organization
- **Current state:** At least six separate comment and thread stores, each with its own tables and unread logic.
- **Evidence:** F-COM-011; module COM-13.
- **Problem:** Unread counts and mentions behave differently on each record type; each new record type copies the pattern again.
- **Proposed change:** Introduce one conversation service keyed by record type and id; move the stores one at a time, keeping their history.
- **Business value:** The same conversation behaviour on every record.
- **User impact:** Everyone who comments on a record.
- **Technical impact:** The six stores named in F-COM-011.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 3 weeks
- **Classification:** Proposed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** New record types need no new table; the unread count is computed by one function.
- **Findings answered:** F-COM-011 · **Follow-up session:** S11 — Technical debt — file splits, layering, dead code

### 3. Navigation and Information Architecture

#### REC-012 — Declare every destination once — one navigation catalogue for all three rails

- **Category:** Navigation and Information Architecture
- **Current state:** The portal sidebar is built from a list inside the layout (16 sections, 91 rows) while the navigation config holds a second portal list (11 sections, 87 rows). They have drifted.
- **Evidence:** F-NAV-001, F-NAV-009, F-NAV-010; `modules/navigation-shell.md`, section A.4.
- **Problem:** A row added to one list is missing from the other, so the bottom bar, the breadcrumbs and the sidebar disagree.
- **Proposed change:** Make one catalogue (address, label, area, gate, badge) the only source for the admin rail, the HR rail, the portal sidebar, its bottom bar, the palette and the badges.
- **Business value:** A page is listed once and appears correctly everywhere.
- **User impact:** All portal roles first; then everyone.
- **Technical impact:** `src/config/system-navigation.ts`, `employee-portal-layout.tsx`, `src/lib/employee-portal/navigation.ts`, the badge components.
- **Dependencies:** A per-role snapshot of today's reachable rows.
- **Risk:** Medium · **Priority:** P1 · **Complexity:** High · **Estimated effort:** 2 to 3 weeks
- **Classification:** Confirmed
- **Confidence:** 2 of 3 findings answered are verified. Not yet verified: F-NAV-009 (likely).
- **Acceptance criteria:** The layout holds no list of its own; for every role the rail equals the agreed snapshot.
- **Findings answered:** F-NAV-001, F-NAV-009, F-NAV-010 · **Follow-up session:** S08 — Navigation restructuring

#### REC-013 — Re-cut the drawer layer into the sixteen areas, finishing the eleven rulings

- **Category:** Navigation and Information Architecture
- **Current state:** Twelve drawers. Field Coaching and Early Birds sit under Time & Leave, Expenses inside the Payroll drawer, Direct Orders beside the CRM boards, and Monthly Closing shares a heading with Targets.
- **Evidence:** F-NAV-004, F-NAV-002; `src/config/sidebar-domains.ts`; `docs/navigation-restructure.md`.
- **Problem:** The drawer layer contradicts rulings 1, 2, 4 and 6 in places, and one audience's screens are split over three drawers.
- **Proposed change:** Apply `PHOENIX_PROPOSED_STRUCTURE.md` Part B and D: sixteen areas, sixteen sections change drawer, no address or gate changes.
- **Business value:** Each kind of work has one home; the rulings hold at every level.
- **User impact:** Every admin-shell role; the same names in the HR rail and the portal.
- **Technical impact:** `sidebar-domains.ts` and the catalogue.
- **Dependencies:** REC-012, REC-018.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Proposed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** Per-role reachable destinations are identical before and after; the ruling tests are green; desktop and phone-width (web) look done.
- **Findings answered:** F-NAV-004, F-NAV-002 · **Follow-up session:** S08 — Navigation restructuring

#### REC-014 — Remove duplicate rows and shared labels, and pin both by test

- **Category:** Navigation and Information Architecture
- **Current state:** About 19 destinations are listed more than once; the same label points at different pages and one page carries different labels; the HR rail repeats rows within itself.
- **Evidence:** F-NAV-005, F-NAV-006, F-NAV-021.
- **Problem:** People cannot tell whether two rows are the same page, and learn the wrong name for a page.
- **Proposed change:** One row and one label per destination per rail; a test that fails on a duplicate or on one label with two addresses.
- **Business value:** A shorter, unambiguous rail.
- **User impact:** Super Admin and HR seats most.
- **Technical impact:** The catalogue.
- **Dependencies:** REC-012.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 2 to 3 days
- **Classification:** Confirmed
- **Confidence:** All 3 findings answered are verified.
- **Acceptance criteria:** The test is green with an empty exemption list.
- **Findings answered:** F-NAV-005, F-NAV-006, F-NAV-021 · **Follow-up session:** S08 — Navigation restructuring

#### REC-015 — Use one name for approvals

- **Category:** Navigation and Information Architecture
- **Current state:** "Approvals Hub" names the drawer, the residual inbox and a portal band; the two code folders are named the opposite way round to what they hold.
- **Evidence:** F-NAV-007.
- **Problem:** People and maintainers mean different things by the same words.
- **Proposed change:** Name the area "Approvals", the residual inbox "Other Approvals", and rename the folders to match.
- **Business value:** Clear wording.
- **User impact:** Approvers.
- **Technical impact:** Labels; `src/lib/approvals-hub/`, `src/lib/action-center/`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 1 to 2 days
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** The label appears on one thing only.
- **Findings answered:** F-NAV-007 · **Follow-up session:** S08 — Navigation restructuring

#### REC-016 — Make the logo link and the landing page the same place for every seat

- **Category:** Navigation and Information Architecture
- **Current state:** For several seats the sidebar logo goes somewhere other than the page the seat lands on.
- **Evidence:** F-NAV-003; `src/lib/auth/landing.ts`.
- **Problem:** "Home" is two different pages.
- **Proposed change:** Read the logo link from the same landing rule.
- **Business value:** Predictable Home.
- **User impact:** Finance Manager, Financial Advisor, HR seats.
- **Technical impact:** The shell and `landing.ts`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 1 day
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** For each role, logo destination equals landing.
- **Findings answered:** F-NAV-003, F-NAV-018 · **Follow-up session:** S08 — Navigation restructuring

#### REC-017 — Breadcrumbs and page titles in all three shells

- **Category:** Navigation and Information Architecture
- **Current state:** Only the portal has breadcrumbs; 14 of 516 pages set a page title; 24 pages are reachable only from a link inside another page.
- **Evidence:** F-NAV-020, F-UXS-007, F-NAV-022.
- **Problem:** On a deep page there is no way to see where you are or go back, and browser tabs and history all read the same.
- **Proposed change:** One page shell that takes the title and breadcrumb from the catalogue; detail pages add their record name.
- **Business value:** People always know where they are.
- **User impact:** Everyone.
- **Technical impact:** The three shells; a shared page header.
- **Dependencies:** REC-012.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** All 3 findings answered are verified.
- **Acceptance criteria:** Every page shows a title and a breadcrumb back to its parent.
- **Findings answered:** F-NAV-020, F-UXS-007, F-NAV-022 · **Follow-up session:** S08 — Navigation restructuring

#### REC-018 — Add the missing guard: every page has a navigation row or a written reason

- **Category:** Navigation and Information Architecture
- **Current state:** Tests check that a link has a page. Nothing checks that a page has a link; 152 pages have no row and 11 appear orphaned. The governing document still describes a 47-row rail.
- **Evidence:** F-NAV-008, F-NAV-015, F-NAV-014, F-NAV-017; `modules/navigation-shell.md`, section C.
- **Problem:** A page can drift out of reach unnoticed, and the document that governs the structure no longer describes it.
- **Proposed change:** A test listing every page as listed, detail-of, public, redirect or in-page-only; bring `docs/navigation-restructure.md` up to date.
- **Business value:** No page is lost; the rules match reality.
- **User impact:** None directly.
- **Technical impact:** One test; one document.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 2 to 3 days
- **Classification:** Confirmed
- **Confidence:** All 4 findings answered are verified.
- **Acceptance criteria:** The test fails when a new page is added with no row and no reason.
- **Findings answered:** F-NAV-008, F-NAV-015, F-NAV-014, F-NAV-017 · **Follow-up session:** S08 — Navigation restructuring

### 4. UI/UX

#### REC-019 — One dialog component for every overlay

- **Category:** UI/UX
- **Current state:** There is no shared dialog. 45 files declare a dialog role and 22 of them use the shared accessibility hook; about 60 overlays are hand-built.
- **Evidence:** F-UXS-001; `modules/ux-consistency.md`, sections A and F.
- **Problem:** Focus, the Escape key and screen-reader behaviour differ from overlay to overlay.
- **Proposed change:** Build one dialog on the existing hook and move the overlays to it in batches.
- **Business value:** The same, accessible behaviour everywhere.
- **User impact:** Everyone.
- **Technical impact:** `src/components/ui/`, the ~60 overlays.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P1 · **Complexity:** Medium · **Estimated effort:** 2 weeks
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** No file outside the shared component declares a dialog role.
- **Findings answered:** F-UXS-001 · **Follow-up session:** S09 — Interface standardization

#### REC-020 — Replace the browser's confirm box on destructive and money actions

- **Category:** UI/UX
- **Current state:** 58 call sites use the browser's own confirm box, including three in the payroll dashboard.
- **Evidence:** F-UXS-002; `payroll-dashboard.tsx:3446, 3486, 3529`.
- **Problem:** The box cannot say what will happen, cannot be styled or translated, and is easy to accept by reflex on an action that moves money or deletes work.
- **Proposed change:** Use the one real confirm dialog, with the consequence stated and the action named on the button; payroll, deductions and deletions first.
- **Business value:** Fewer accidental irreversible actions.
- **User impact:** Finance, HR, Super Admin first.
- **Technical impact:** 58 sites; the confirm dialog.
- **Dependencies:** REC-019.
- **Risk:** Low · **Priority:** P1 · **Complexity:** Low · **Estimated effort:** 3 to 4 days
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** A search for the browser confirm call returns nothing.
- **Findings answered:** F-UXS-002, F-COM-021 · **Follow-up session:** S09 — Interface standardization

#### REC-021 — One table shell

- **Category:** UI/UX
- **Current state:** 157 files draw a raw table with no shared shell.
- **Evidence:** F-UXS-003.
- **Problem:** Sorting, empty rows, fitting the screen and the phone-width card view are rebuilt, differently, in each.
- **Proposed change:** A shared table that applies the fixed layout, the column groups and the card switch; move tables as their pages are touched.
- **Business value:** The fits-the-screen rule is met once, by construction.
- **User impact:** Everyone who reads a table.
- **Technical impact:** `src/components/ui/`, 157 files over time.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 3 to 4 weeks, spread
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** New tables use the shell (lint rule); measured: no horizontal scroll at desktop or phone width on converted pages.
- **Findings answered:** F-UXS-003 · **Follow-up session:** S09 — Interface standardization

#### REC-022 — Wire labels, errors and unsaved-change protection into the form kit

- **Category:** UI/UX
- **Current state:** Form accessibility wiring is thin, and unsaved-change protection exists in 6 files.
- **Evidence:** F-UXS-005, F-UXS-006.
- **Problem:** A field's error is not announced, and a long form can be lost by a stray click.
- **Proposed change:** Have the one form kit link label, hint and error to the field, and offer leave-page protection as an option.
- **Business value:** Fewer lost entries; accessible forms.
- **User impact:** Everyone who fills a form.
- **Technical impact:** `src/components/ui/form-kit.tsx`, `form-tokens.ts`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** 1 of 2 findings answered are verified. Not yet verified: F-UXS-006 (likely).
- **Acceptance criteria:** Every field built with the kit has a programmatic label and error link.
- **Findings answered:** F-UXS-005, F-UXS-006 · **Follow-up session:** S09 — Interface standardization

#### REC-023 — Error boundaries for every area, and a not-found page

- **Category:** UI/UX
- **Current state:** 11 error boundaries serve 516 pages and there is no not-found page.
- **Evidence:** F-ENG-009, F-UXS-008.
- **Problem:** A failure in one panel can blank a whole area, and a wrong address shows the framework's default page.
- **Proposed change:** One boundary per area and per workspace, and a not-found page with a way back.
- **Business value:** A failure stays local and explains itself.
- **User impact:** Everyone.
- **Technical impact:** `app/**/error.tsx`, `app/not-found.tsx`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 2 to 3 days
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** Each top-level area has a boundary; a wrong address shows the not-found page inside the shell.
- **Findings answered:** F-ENG-009, F-UXS-008 · **Follow-up session:** S09 — Interface standardization

#### REC-024 — Shared empty, loading and error states

- **Category:** UI/UX
- **Current state:** Empty states are hand-built per module.
- **Evidence:** F-UXS-009; `modules/ux-consistency.md`, section E.
- **Problem:** "No data", "still loading" and "could not load" look alike or differ by module; an unavailable source can read as a zero.
- **Proposed change:** Three shared components and a rule that an unavailable source says so.
- **Business value:** No false zeros.
- **User impact:** Everyone.
- **Technical impact:** `src/components/ui/`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P3 · **Complexity:** Low · **Estimated effort:** 3 to 4 days
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** Converted pages show the three states distinctly.
- **Findings answered:** F-UXS-009 · **Follow-up session:** S09 — Interface standardization

#### REC-025 — Keyboard access for clickable elements

- **Category:** UI/UX
- **Current state:** Clickable non-interactive elements have no keyboard support.
- **Evidence:** F-UXS-010.
- **Problem:** They cannot be reached or operated without a mouse.
- **Proposed change:** Turn them into buttons or links; add the lint rule.
- **Business value:** Accessible controls.
- **User impact:** Keyboard and assistive-technology users.
- **Technical impact:** The files listed in F-UXS-010.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 2 to 3 days
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** The accessibility lint rule passes with no exemption.
- **Findings answered:** F-UXS-010 · **Follow-up session:** S09 — Interface standardization

#### REC-026 — Close the gaps in the design system: tokens, one formatter, one of each primitive, one wording list

- **Category:** UI/UX
- **Current state:** Type size and colour bypass the tokens at scale; dates and numbers are formatted ad hoc beside the shared helpers; badge, button, select and toast each have overlapping versions; action wording varies.
- **Evidence:** F-UXS-011, F-UXS-012, F-UXS-017, F-UXS-014, F-UXS-015, F-SAL-014, F-RCT-015.
- **Problem:** The same thing looks and reads differently across modules, and a brand change needs a search of the whole code.
- **Proposed change:** Lint against raw sizes and colours; one date and number helper; one of each primitive; a short wording list for actions.
- **Business value:** A consistent look that can be changed in one place.
- **User impact:** Everyone.
- **Technical impact:** `src/styles/tokens.css`, `src/components/ui/`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 3 to 4 weeks, spread
- **Classification:** Confirmed
- **Confidence:** 6 of 7 findings answered are verified (F-SAL-014, F-RCT-015 since 19 November). Not yet verified: F-UXS-015 (likely).
- **Acceptance criteria:** The lint rules pass on changed files; one primitive of each kind remains.
- **Findings answered:** F-UXS-011, F-UXS-012, F-UXS-017, F-UXS-014, F-UXS-015, F-SAL-014, F-RCT-015 · **Follow-up session:** S09 — Interface standardization

### 5. Cross-Module Integration

#### REC-027 — Make the hire hand-off complete or self-repairing

- **Category:** Cross-Module Integration
- **Current state:** Hiring a person is a chain of independent writes with no compensation, and the steps after the employee row (account, mailbox, device, probation) are best-effort with no reconciler.
- **Evidence:** F-HR-002 (`app/api/employees/route.ts:226-293`), F-RCT-008.
- **Problem:** A failure part-way leaves an employee without an account or a probation case, and nobody is told.
- **Proposed change:** Record each hand-off step as a row with a status; a reconciler retries or raises the unfinished ones to HR.
- **Business value:** No half-hired employee.
- **User impact:** HR, new joiners.
- **Technical impact:** `src/lib/employees/`, the offer acceptance path, the new-hire account and mailbox services.
- **Dependencies:** REC-038.
- **Risk:** Medium · **Priority:** P1 · **Complexity:** High · **Estimated effort:** 2 weeks
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** A forced failure at each step leaves a visible, retryable item and no silent gap.
- **Findings answered:** F-HR-002, F-RCT-008 · **Follow-up session:** S05 — Workflow and hand-off fixes

#### REC-028 — Complete a resignation in the right order

- **Category:** Cross-Module Integration
- **Current state:** "Complete a resignation" marks the record completed before the employee is changed.
- **Evidence:** F-HR-003 (`resignations/service.ts:2369-2431`).
- **Problem:** If the second step fails, the resignation reads as done while the person is still active — still paid, still holding access.
- **Proposed change:** Change the employee first, mark completed last, inside one database function; raise a visible item on failure.
- **Business value:** Exit state is always true.
- **User impact:** HR, Finance, the leaver.
- **Technical impact:** `src/lib/resignations/service.ts` (a migration for the function).
- **Dependencies:** REC-038.
- **Risk:** Medium · **Priority:** P1 · **Complexity:** Medium · **Estimated effort:** 3 to 5 days
- **Classification:** Confirmed
- **Confidence:** 1 of 2 findings answered are verified. Not yet verified: F-HR-004 (likely).
- **Acceptance criteria:** A forced failure leaves the resignation not completed.
- **Findings answered:** F-HR-003, F-HR-004 · **Follow-up session:** S05 — Workflow and hand-off fixes

#### REC-029 — Carry an expense approved after the month was published into the next run

- **Category:** Cross-Module Integration
- **Current state:** An expense approved after its payout month was published is picked up by no later run.
- **Evidence:** F-PAY-011.
- **Problem:** An approved claim can go unpaid with nothing on screen saying so.
- **Proposed change:** A carry-forward rule and a visible "approved, not yet in a run" list. The rule itself is the owner's to set on the payroll screen, not in code review.
- **Business value:** No approved claim is forgotten.
- **User impact:** Claimants, Finance.
- **Technical impact:** `src/lib/outstation/`, the run's expense step.
- **Dependencies:** A business rule from the owner.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Validation Required
- **Confidence:** 0 of 1 findings answered are verified. Not yet verified: F-PAY-011 (likely).
- **Acceptance criteria:** A late-approved claim appears in the list and in the next run.
- **Findings answered:** F-PAY-011 · **Follow-up session:** S02 — Money integrity — payroll, deductions, disputes, collections

#### REC-030 — When a closing is published, refresh everything that shows its figures

- **Category:** Cross-Module Integration
- **Current state:** Publishing a closing does not clear the Weekly Stock or Source of Sales dashboard caches.
- **Evidence:** F-SAL-009.
- **Problem:** A dashboard can show yesterday's figures beside today's published closing.
- **Proposed change:** Publish emits one event that clears the dependent caches.
- **Business value:** Screens agree with the published month at once.
- **User impact:** Sales, Finance, CEO.
- **Technical impact:** The closing publish path and the two caches.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 1 to 2 days
- **Classification:** Validation Required
- **Confidence:** 0 of 1 findings answered are verified. Not yet verified: F-SAL-009 (likely).
- **Acceptance criteria:** After a publish, both dashboards read the new figures on the next load.
- **Findings answered:** F-SAL-009 · **Follow-up session:** S06 — Sales truth and data consistency

#### REC-031 — Every waiting decision reaches an attention surface

- **Category:** Cross-Module Integration
- **Current state:** Deduction disputes are not a source on the Needs You board, and an email that fails five times stops for good with no alert for a single approval email.
- **Evidence:** F-NAV-011, F-COM-016.
- **Problem:** A decision can wait unseen.
- **Proposed change:** Add a light dispute source to the board without widening its lanes, and a re-queue action and alert for a stopped approval email.
- **Business value:** Nothing waits unseen.
- **User impact:** Super Admin, approvers.
- **Technical impact:** `src/lib/needs-you/sources.ts`, the outbox.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 2 to 3 days
- **Classification:** Validation Required
- **Confidence:** 0 of 2 findings answered are verified. Not yet verified: F-NAV-011 (likely), F-COM-016 (likely).
- **Acceptance criteria:** An open dispute and a stopped approval email each appear on a board.
- **Findings answered:** F-NAV-011, F-COM-016 · **Follow-up session:** S05 — Workflow and hand-off fixes

### 6. Business Process Optimization

#### REC-032 — One approvals interface, and one way for a module to raise an approval

- **Category:** Business Process Optimization
- **Current state:** Modules raise approval notices in three different ways, and each inbox has its own row and wording.
- **Evidence:** F-COM-024, F-UXS-014; `modules/navigation-shell.md`, section E.
- **Problem:** An approver learns a different screen per module, and a new module copies whichever pattern is nearest.
- **Proposed change:** One approval row and action set, one function to raise an approval. Marketing keeps its own inbox. Who approves does not change.
- **Business value:** Faster, more reliable decisions.
- **User impact:** Every approver.
- **Technical impact:** The approval inboxes; the notification call sites.
- **Dependencies:** REC-005.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 3 weeks
- **Classification:** Proposed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** Every approval type renders with the shared row and is raised through the one function.
- **Findings answered:** F-COM-024 · **Follow-up session:** S05 — Workflow and hand-off fixes

#### REC-033 — Give a safety report a lifecycle and an owner

- **Category:** Business Process Optimization
- **Current state:** A submitted safety report never changes status and notifies nobody.
- **Evidence:** F-MKT-004; module MKT-09.
- **Problem:** A report can sit unread; there is no record of who assessed it or when.
- **Proposed change:** Statuses (received, under assessment, closed), a notice to the responsible person, and a due-date view. Who that person is, is the owner's decision.
- **Business value:** Reports are seen and followed to a close.
- **User impact:** Reporters, the pharmacovigilance owner.
- **Technical impact:** `src/lib/report-it/`, a migration.
- **Dependencies:** REC-051; an owner decision on the recipient.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Validation Required
- **Confidence:** 0 of 1 findings answered are verified. Not yet verified: F-MKT-004 (likely).
- **Acceptance criteria:** A new report notifies the named owner and its status can be followed to closed.
- **Findings answered:** F-MKT-004 · **Follow-up session:** S05 — Workflow and hand-off fixes

#### REC-034 — One vacancy model, so that accepting an offer cannot be blocked by a disagreement

- **Category:** Business Process Optimization
- **Current state:** Two vacancy models can disagree and block acceptance; the difference is not stated on screens.
- **Evidence:** F-RCT-010, F-RCT-015.
- **Problem:** A hire can stall at the last step for a reason the user cannot see.
- **Proposed change:** Confirm the case with data, then make the seat model the record and the other a view of it.
- **Business value:** Hiring does not stall at acceptance.
- **User impact:** HR Resourcing, hiring managers.
- **Technical impact:** `src/lib/recruitment/` requisition and seat files.
- **Dependencies:** Validation with live data.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week after validation
- **Classification:** Validation Required
- **Confidence:** 0 of 1 findings answered are verified. Not yet verified: F-RCT-010 (likely).
- **Acceptance criteria:** The blocking case is reproduced, then no longer occurs.
- **Findings answered:** F-RCT-010 · **Follow-up session:** S05 — Workflow and hand-off fixes

#### REC-035 — Guard the two payroll steps that can be repeated or undone too late

- **Category:** Business Process Optimization
- **Current state:** A run can be cancelled in "ready", after finance may already have executed the bank files; a second approve on an accepted expense claim re-runs the push to payroll.
- **Evidence:** F-PAY-016, F-PAY-015.
- **Problem:** A cancelled run that was already paid, or a claim pushed twice.
- **Proposed change:** Record "bank files downloaded" and block cancel after it without an explicit override; make the push idempotent.
- **Business value:** Payroll state matches what the bank did.
- **User impact:** Finance, Super Admin.
- **Technical impact:** `src/lib/automated-payroll/`, `src/lib/outstation/`.
- **Dependencies:** None.
- **Risk:** Medium · **Priority:** P3 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** 2 of 2 findings answered are verified (F-PAY-015 since 19 November).
- **Acceptance criteria:** Cancel after download is refused; a second approve changes nothing.
- **Findings answered:** F-PAY-016, F-PAY-015 · **Follow-up session:** S02 — Money integrity — payroll, deductions, disputes, collections

### 7. Database Architecture

#### REC-036 — Close the recovery gap on the database that pays people

- **Category:** Database Architecture
- **Current state:** Production has no point-in-time recovery; seven daily backups are the whole recovery story, with an hourly snapshot job for a named set of tables.
- **Evidence:** F-DB-011; `AGENTS.md` §2.3. The plan setting itself was not read from the provider's dashboard.
- **Problem:** A bad bulk write in the afternoon can lose up to a day of every module's work outside the snapshot set.
- **Proposed change:** Two options, both the owner's to choose on the database provider's add-ons screen and never in chat: switch on point-in-time recovery, or widen the hourly snapshot set to every money and people table and rehearse a restore into a scratch project.
- **Business value:** A mistake costs minutes, not a day.
- **User impact:** Everyone, indirectly.
- **Technical impact:** Provider configuration; the snapshot job; a written, rehearsed restore procedure.
- **Dependencies:** An owner decision; it carries a recurring cost.
- **Risk:** Low · **Priority:** P0 · **Complexity:** Low · **Estimated effort:** 1 day to configure; 2 days to rehearse a restore
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** A restore to a named minute is rehearsed and timed, or the snapshot set is shown to cover every money and people table.
- **Findings answered:** F-DB-011 · **Follow-up session:** S03 — Database integrity and recovery

#### REC-037 — Let the database protect the employee key

- **Category:** Database Architecture
- **Current state:** 564 columns named for the employee id sit in 330 tables; 81 carry a foreign key. 228 of 559 tables have no foreign key in either direction.
- **Evidence:** F-DB-001, F-HR-009.
- **Problem:** A mistyped or differently-cased id creates rows that belong to nobody; one casing repair was already needed.
- **Proposed change:** Normalise on write in one function, add a check constraint, then add foreign keys table by table, money and leave tables first, each after an orphan count.
- **Business value:** No orphan money or leave rows.
- **User impact:** None directly.
- **Technical impact:** Migrations; the id helper.
- **Dependencies:** One shared employee-id helper, built here first and reused by the later helper consolidation.
- **Risk:** Medium · **Priority:** P1 · **Complexity:** High · **Estimated effort:** 3 to 4 weeks, in slices
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** The money, leave and attendance tables all carry the foreign key; the orphan count is zero and stays zero.
- **Findings answered:** F-DB-001, F-DB-006 · **Follow-up session:** S03 — Database integrity and recovery

#### REC-038 — Make every multi-step money or status change one atomic operation

- **Category:** Database Architecture
- **Current state:** A dispute decision is five or six separate writes with the decided event last; a collection is read, computed and written with no lock; a candidate merge, a retention update and two approvals are sequences of separate writes.
- **Evidence:** F-PAY-005, F-MKT-005 (`direct-orders/service.ts:7973-8048`), F-PAY-004, F-PAY-014, F-PAY-017, F-RCT-005, F-HR-011, F-HR-010, F-MKT-006.
- **Problem:** A failure or two people acting at once leaves a half-applied decision or a wrong balance.
- **Proposed change:** Move each into one database function with a row lock or a version check; the caller gets all or nothing.
- **Business value:** Balances and decisions are always whole.
- **User impact:** Finance, HR, order desk.
- **Technical impact:** The services named in the findings; migrations for the functions.
- **Dependencies:** None.
- **Risk:** Medium · **Priority:** P1 · **Complexity:** High · **Estimated effort:** 3 weeks
- **Classification:** Confirmed
- **Confidence:** 4 of 9 findings answered are verified. Not yet verified: F-PAY-004 (likely), F-PAY-014 (likely), F-PAY-017 (likely), F-HR-010 (likely), F-MKT-006 (likely).
- **Acceptance criteria:** For each operation a test forces a failure after the first write and finds nothing changed; a two-caller test produces one winner.
- **Findings answered:** F-PAY-005, F-MKT-005, F-PAY-004, F-PAY-014, F-PAY-017, F-RCT-005, F-HR-011, F-HR-010, F-MKT-006 · **Follow-up session:** S02 — Money integrity — payroll, deductions, disputes, collections

#### REC-039 — Keep a change history for the employee record and for deduction decisions

- **Category:** Database Architecture
- **Current state:** The employee master keeps no change history beyond salary; a deduction decision overwrites the previous one with no history row.
- **Evidence:** F-HR-001, F-PAY-003.
- **Problem:** "Who changed this, and from what?" cannot be answered for a person's record or for a decision that takes money from pay.
- **Proposed change:** An append-only history table for each, written by a database trigger so no code path can skip it.
- **Business value:** Every change to a person's record or pay decision can be traced.
- **User impact:** HR, Finance, auditors.
- **Technical impact:** Two migrations; read views in Employee 360 and the deductions screen.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P1 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** An edit by any route produces a history row with who, when, before and after.
- **Findings answered:** F-HR-001, F-PAY-003 · **Follow-up session:** S03 — Database integrity and recovery

#### REC-040 — Decide the snapshot schemas, empty tables and unused indexes — by record, not by sweep

- **Category:** Database Architecture
- **Current state:** 156 snapshot schemas hold 755 tables; the oldest reaches its 90-day limit on 24 November 2026. 88 application tables are empty; 404 indexes are unused and 12 are duplicates; the largest sales import table carries about twelve overlapping indexes.
- **Evidence:** F-DB-002, F-DB-007, F-DB-005, F-SAL-005.
- **Problem:** With no point-in-time recovery, a snapshot may be the only copy of a past state; an unreviewed drop loses it, and never reviewing lets the pile grow by half in six weeks.
- **Proposed change:** A dated review: per schema keep, export or drop, decided by the owner; the same for empty tables; duplicate indexes dropped first as the safe win.
- **Business value:** Recovery material is kept on purpose; the database is leaner.
- **User impact:** None directly.
- **Technical impact:** A review sheet; migrations.
- **Dependencies:** REC-036.
- **Risk:** Medium · **Priority:** P1 · **Complexity:** Low · **Estimated effort:** 3 to 4 days for the review; drops as decided
- **Classification:** Confirmed
- **Confidence:** 3 of 4 findings answered are verified. Not yet verified: F-SAL-005 (likely).
- **Acceptance criteria:** Every snapshot schema past 90 days has a recorded decision before anything is dropped.
- **Findings answered:** F-DB-002, F-DB-007, F-DB-005, F-SAL-005 · **Follow-up session:** S03 — Database integrity and recovery

#### REC-041 — Make the repository able to reproduce the production schema

- **Category:** Database Architecture
- **Current state:** The migration ledger holds 1,549 rows against 1,194 files; 63 loose SQL files sit beside the migrations folder; one active edge function has no source in the repository.
- **Evidence:** F-DB-010, F-ENG-016, F-DB-013.
- **Problem:** A fresh environment cannot be built from the repository, so staging cannot rehearse production and a lost database could not be rebuilt from code.
- **Proposed change:** Capture a schema baseline, compare it to production in a scheduled check, file or archive the 63 loose files, and bring the edge function's source in.
- **Business value:** The schema is known and rebuildable.
- **User impact:** None directly.
- **Technical impact:** `supabase/`; one scheduled comparison.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** All 3 findings answered are verified.
- **Acceptance criteria:** A scratch database built from the repository matches production's catalogue.
- **Findings answered:** F-DB-010, F-ENG-016, F-DB-013 · **Follow-up session:** S03 — Database integrity and recovery

### 8. Performance

#### REC-042 — Index the four hottest tables for the way they are actually read

- **Category:** Performance
- **Current state:** Since 1 November: 18,309 full scans reading 1.89 billion rows on the 116-thousand-row visits table; 46,429 scans on the 28-thousand-row customers table; 11,972 on the sales customer map; 14,031 on the sales fact rollup.
- **Evidence:** F-DB-003 (counters VERIFIED from production statistics; cause LIKELY).
- **Problem:** Every field screen and sales read pays for a full table read; it grows with every visit recorded.
- **Proposed change:** Read the slow-query log for the exact predicates, then add the matching indexes or rewrite the predicate that cannot use one; measure before and after.
- **Business value:** Faster field and sales screens; headroom for growth.
- **User impact:** Reps, field managers, sales readers.
- **Technical impact:** Migrations; a few queries in `src/lib/phoenix-crm/` and `src/lib/sales/`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P1 · **Complexity:** Medium · **Estimated effort:** 3 to 5 days
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** Full-scan counters on the four tables fall by at least 90% over a comparable week.
- **Findings answered:** F-DB-003 · **Follow-up session:** S10 — Performance optimization
- **Status (19 November):** the heaviest statements were planned on production. They already use their indexes; the full-table reads come from company-wide reads called about 1,200 times a day and their planning cost. No index was added. The fix is to call them less often (continuation, section 16.1).

#### REC-043 — Fix the database functions that run slow or hit their time limit

- **Category:** Performance
- **Current state:** Several functions are slow or breach their time limit.
- **Evidence:** F-DB-004.
- **Problem:** A timed-out function surfaces as an empty screen or a failed job.
- **Proposed change:** Take the worst by total time, read the plan, fix or pre-compute.
- **Business value:** Fewer blank dashboards and failed jobs.
- **User impact:** Sales and CRM readers.
- **Technical impact:** The functions named in F-DB-004.
- **Dependencies:** REC-042.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** 1 of 2 findings answered are verified. Not yet verified: F-CRM-010 (likely).
- **Acceptance criteria:** No function in the list exceeds its limit over a week.
- **Findings answered:** F-DB-004, F-CRM-010 · **Follow-up session:** S10 — Performance optimization

#### REC-044 — Remove database calls made one at a time inside loops

- **Category:** Performance
- **Current state:** The mapping-save and address-heal paths make up to 2,000 calls in sequence; CRM writes are awaited one at a time in loops; single-record actions read the whole directory.
- **Evidence:** F-SAL-004, F-CRM-009, F-CRM-006, F-HR-020.
- **Problem:** Long waits and time-outs on bulk saves.
- **Proposed change:** Batch the writes and reads; pass lists to one call.
- **Business value:** Bulk saves finish in seconds.
- **User impact:** Mapping, CRM and HR users.
- **Technical impact:** The files named in the findings.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** 3 of 4 findings answered are verified. Not yet verified: F-CRM-006 (likely).
- **Acceptance criteria:** The named paths make a constant number of calls regardless of row count.
- **Findings answered:** F-SAL-004, F-CRM-009, F-CRM-006, F-HR-020 · **Follow-up session:** S10 — Performance optimization

#### REC-045 — Render on the server where a page only shows data, and lighten the client bundles

- **Category:** Performance
- **Current state:** Nearly every component is a client component; the shell and workspaces carry heavy client code; the whole Phoenix CRM screen folder is sent to the phone browser.
- **Evidence:** F-ENG-008, F-UXS-013, F-CRM-012; F-PLT-014 and F-PLT-015 (19 November: production's own page times — taps fast, full portal loads past the usual lines, office pages never timed).
- **Problem:** Slow first load, most of all on a phone on a field connection.
- **Proposed change:** Measure bundle size per route; move read-only pages to server rendering; load heavy panels on demand.
- **Business value:** Faster first load in the field.
- **User impact:** Reps first.
- **Technical impact:** `app/**`, `src/components/**`.
- **Dependencies:** A bundle measurement.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 3 to 4 weeks, spread
- **Classification:** Validation Required
- **Confidence:** 3 of 5 findings answered are verified (F-PLT-014 and F-PLT-015 since 19 November). Not yet verified: F-ENG-008 (likely), F-CRM-012 (likely).
- **Acceptance criteria:** Measured script size for the rep's start page falls by an agreed amount.
- **Findings answered:** F-ENG-008, F-UXS-013, F-CRM-012, F-PLT-014, F-PLT-015 (added 19 November 2026) · **Follow-up session:** S10 — Performance optimization

#### REC-046 — Protect the heavy reads with caps and single-flight

- **Category:** Performance
- **Current state:** Concurrent readers can recompute the same heavy month; one report pages a whole view with an exact count; one list takes an uncapped page size; a public endpoint reads three whole tables per call; a recording upload buffers up to 256 MB in memory twice.
- **Evidence:** F-SAL-011, F-CRM-002, F-MKT-003, F-PLT-001, F-COM-006.
- **Problem:** A few simultaneous requests can exhaust the server's memory or the database's time.
- **Proposed change:** One computation shared by concurrent callers; page-size caps; a cache and rate limit on the public count; stream the upload.
- **Business value:** The system stays responsive under load.
- **User impact:** Everyone, indirectly.
- **Technical impact:** The five paths named.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** 3 of 5 findings answered are verified (F-SAL-011 since 19 November). Not yet verified: F-CRM-002 (likely), F-COM-006 (likely).
- **Acceptance criteria:** Each path has a stated cap and a test for it; the public count is served from cache.
- **Findings answered:** F-SAL-011, F-CRM-002, F-MKT-003, F-PLT-001, F-COM-006 · **Follow-up session:** S10 — Performance optimization

### 9. Reliability

#### REC-047 — Make the held-salary record impossible to lose silently

- **Category:** Reliability
- **Current state:** Held-salary balances are rebuilt from a log row whose write is allowed to fail silently, and the reader returns an empty result when the read fails.
- **Evidence:** F-PAY-002 (`automated-payroll/audit.ts:18-54`, `held-settlements.ts:440-441`).
- **Problem:** A failed log write means a held salary is forgotten: the person is not paid what is owed and nothing on screen shows it.
- **Proposed change:** Write the hold to its own table inside the same transaction as the hold decision; make the reader fail loudly instead of returning empty; reconcile existing holds against the log once.
- **Business value:** No held amount can vanish.
- **User impact:** Finance, the employees concerned.
- **Technical impact:** `src/lib/automated-payroll/`, a migration.
- **Dependencies:** None. Any correction to a past balance is decided on the payroll screen by the owner, not by this change.
- **Risk:** Medium · **Priority:** P0 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** A forced failure of the write aborts the hold; a forced read failure shows an error, not an empty list.
- **Findings answered:** F-PAY-002 · **Follow-up session:** S02 — Money integrity — payroll, deductions, disputes, collections

#### REC-048 — Send every approval-path message through the outbox, with a re-queue and an alert

- **Category:** Reliability
- **Current state:** Approval-path emails for leave, offers, CEO approvals and interview invitations are sent directly, outside the outbox; outbound WhatsApp is outside the notification ledger.
- **Evidence:** F-COM-001, F-COM-010, F-COM-016.
- **Problem:** A failed send is not retried and leaves no record, so an approver may never learn something is waiting.
- **Proposed change:** Queue them like every other notice; add a re-queue action; record WhatsApp sends in the same ledger. No change to who is told or by which channel.
- **Business value:** Approvals do not stall on a lost message.
- **User impact:** Approvers, candidates.
- **Technical impact:** `src/lib/notifications/`, the four direct senders.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P1 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** 1 of 3 findings answered are verified. Not yet verified: F-COM-001 (likely), F-COM-016 (likely).
- **Acceptance criteria:** No approval-path send bypasses the outbox; a forced provider failure is retried and visible.
- **Findings answered:** F-COM-001, F-COM-010, F-COM-016 · **Follow-up session:** S04 — Notification and communication reliability

#### REC-049 — Split the long scheduled jobs and give every job a heartbeat

- **Category:** Reliability
- **Current state:** One daily route runs more than 22 jobs in one request, another about 25, a mailbox route five robot jobs in series; 2 of 50 scheduled routes record no heartbeat.
- **Evidence:** F-COM-008, F-HR-012, F-COM-007, F-PLT-005.
- **Problem:** One slow job starves the rest of the request, and a job that stops running is not noticed.
- **Proposed change:** One route per job or a step budget with resume; every job records a heartbeat that the existing monitor reads.
- **Business value:** A stopped job is seen the same day.
- **User impact:** None directly; HR and Finance rely on the results.
- **Technical impact:** `app/api/cron/**`, the scheduler's job list.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** 3 of 4 findings answered are verified (F-COM-007 since 19 November). Not yet verified: F-COM-008 (likely).
- **Acceptance criteria:** Every scheduled route has a heartbeat; no route runs more than one unbounded job.
- **Findings answered:** F-COM-008, F-HR-012, F-COM-007, F-PLT-005 · **Follow-up session:** S04 — Notification and communication reliability

#### REC-050 — A time limit on every call to an outside service

- **Category:** Reliability
- **Current state:** 4 of 52 files that call outside services set no time limit; the video-meeting client is one.
- **Evidence:** F-ENG-019, F-RCT-003.
- **Problem:** A hung provider holds a request open until the platform kills it.
- **Proposed change:** One shared fetch helper with a default limit and one retry policy.
- **Business value:** A slow provider degrades one feature, not the request.
- **User impact:** Recruiters and others using integrations.
- **Technical impact:** The four files; a shared helper.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 1 to 2 days
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** A test finds no outbound call without a limit.
- **Findings answered:** F-ENG-019, F-RCT-003 · **Follow-up session:** S05 — Workflow and hand-off fixes

### 10. Security and Permissions

#### REC-051 — Bring patient safety data up to the standard its sensitivity needs

- **Category:** Security and Permissions
- **Current state:** The submit route checks sign-in only, not the report permission; reading a report is not logged (the audit table has no reader or writer); the per-person read-all grant is handed out by hand in SQL.
- **Evidence:** F-MKT-001 (`app/api/report-it/submit/route.ts:30-40`), F-MKT-002, F-MKT-009, F-MKT-003.
- **Problem:** Access to patient data cannot be shown to be controlled or traced.
- **Proposed change:** Assert the permission on submit; log every read; manage the read-all grant on a Super Admin screen with an audit row. No audience is widened.
- **Business value:** Demonstrable control over the most sensitive data in the system.
- **User impact:** Reporters (no change), the pharmacovigilance owner, Super Admin.
- **Technical impact:** `src/lib/report-it/`, its routes, one admin screen, the audit table.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P1 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** All 3 findings answered are verified.
- **Acceptance criteria:** A read writes an audit row; a grant change writes one; a role without the permission is refused on submit.
- **Findings answered:** F-MKT-001, F-MKT-002, F-MKT-009 · **Follow-up session:** S01 — Security and authorization hardening

#### REC-052 — Finish the step that removes a leaver's mail app passwords

- **Category:** Security and Permissions
- **Current state:** The step cannot run: a calibration flag is false and four controls were never calibrated.
- **Evidence:** F-COM-003 (`clear-app-passwords.ts:58`).
- **Problem:** A person who has left may keep a working mail password until someone removes it by hand.
- **Proposed change:** Calibrate the four controls against the provider console, switch the step on, and add a report of leavers whose passwords are still present.
- **Business value:** A leaver's mail access ends when it should.
- **User impact:** HR, Super Admin.
- **Technical impact:** `src/lib/mailbox-offboarding/`.
- **Dependencies:** Access to the mail provider's console by the owner.
- **Risk:** Medium · **Priority:** P0 · **Complexity:** Medium · **Estimated effort:** 3 to 5 days
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** The step runs on a test mailbox; the report lists zero leavers with a live app password.
- **Findings answered:** F-COM-003, F-COM-023 · **Follow-up session:** S01 — Security and authorization hardening

#### REC-053 — Put a permission and a rate limit on internal messaging

- **Category:** Security and Permissions
- **Current state:** Any signed-in account can message any employee with company email, with no permission check and no rate limit.
- **Evidence:** F-COM-004 (`app/api/messages/route.ts`).
- **Problem:** One compromised or careless account can mail the whole company from a trusted sender.
- **Proposed change:** A messaging permission, recipient scope by role, a per-sender limit, and an audit row.
- **Business value:** The company sender cannot be abused.
- **User impact:** Everyone who messages.
- **Technical impact:** `app/api/messages/route.ts`, `src/lib/messages/`.
- **Dependencies:** An owner decision on who may message whom.
- **Risk:** Low · **Priority:** P1 · **Complexity:** Low · **Estimated effort:** 2 to 3 days
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** A sender past the limit is refused; a role without the permission is refused.
- **Findings answered:** F-COM-004 · **Follow-up session:** S01 — Security and authorization hardening

#### REC-054 — Log and limit every download of payroll bank files and finance sheets

- **Category:** Security and Permissions
- **Current state:** Downloading the bank-transfer files and finance sheets of a run writes no audit row and has no rate limit.
- **Evidence:** F-PAY-001 (`run-service.ts:3230-3536`).
- **Problem:** The files that carry every salary and account can be taken with no trace.
- **Proposed change:** An audit row per download with who, when and which run; a limit; a visible download history on the run.
- **Business value:** Traceability of the most sensitive export.
- **User impact:** Finance, Super Admin.
- **Technical impact:** `src/lib/automated-payroll/run-service.ts` and its download route.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P1 · **Complexity:** Low · **Estimated effort:** 1 to 2 days
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** Each download appears in the run's history.
- **Findings answered:** F-PAY-001 · **Follow-up session:** S01 — Security and authorization hardening

#### REC-055 — Hash stored link tokens, expire them, and limit lookups

- **Category:** Security and Permissions
- **Current state:** Share-link and territory-preview tokens are stored in clear; interview calendar links never expire; token lookups are not rate limited; older share passcodes verify with an unsalted hash; the email signature address is permanent and unmetered.
- **Evidence:** F-MKT-012, F-SAL-006, F-RCT-004, F-RCT-016, F-PLT-007.
- **Problem:** A copy of the table, or patient guessing, opens the links.
- **Proposed change:** Store a hash; give each link an expiry; rate-limit by address; re-hash old passcodes on next use.
- **Business value:** A leaked table or log does not open a link.
- **User impact:** Holders of shared links (old links must be reissued once).
- **Technical impact:** The five token stores.
- **Dependencies:** None.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** 3 of 5 findings answered are verified. Not yet verified: F-MKT-012 (likely), F-SAL-006 (likely).
- **Acceptance criteria:** No token column holds a usable value; expired links are refused.
- **Findings answered:** F-MKT-012, F-SAL-006, F-RCT-004, F-RCT-016, F-PLT-007 · **Follow-up session:** S01 — Security and authorization hardening

#### REC-056 — Check uploaded files by their content and size at the door

- **Category:** Security and Permissions
- **Current state:** Spreadsheet uploads pass on extension or declared type; CV and photo uploads trust the declared type; two size gates rely on headers; two storage buckets accept any file type and one has no size limit.
- **Evidence:** F-PLT-006, F-RCT-009, F-RCT-012, F-RCT-007, F-DB-012, F-COM-022.
- **Problem:** A file that is not what it claims can be stored and later served.
- **Proposed change:** One upload helper that checks the leading bytes and the size before storage; bucket limits to match.
- **Business value:** Only expected file types are stored.
- **User impact:** Uploaders (no change for valid files).
- **Technical impact:** 76 upload routes through one helper; bucket settings.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** 2 of 6 findings answered are verified. Not yet verified: F-PLT-006 (likely), F-RCT-012 (likely), F-RCT-007 (likely), F-COM-022 (likely).
- **Acceptance criteria:** A renamed file of another type is refused by every upload route.
- **Findings answered:** F-PLT-006, F-RCT-009, F-RCT-012, F-RCT-007, F-DB-012, F-COM-022 · **Follow-up session:** S07 — API boundary — validation, errors, shared guards

#### REC-057 — Replace role-name checks with permissions, and check the record as well as the role

- **Category:** Security and Permissions
- **Current state:** Fingerprint-deduction decisions sit behind a role-name check; the ROI refresh hard-codes two role names; the employee edit route has no per-record scope check; one role is both allowed and excluded on two rows.
- **Evidence:** F-HR-013, F-MKT-010, F-HR-025, F-NAV-016.
- **Problem:** A role rename or a new role silently gains or loses a power; an edit may reach a record outside the caller's scope.
- **Proposed change:** Named permissions for the two actions; a scope check on employee edit; resolve the contradictory rows. No audience is widened.
- **Business value:** Access is decided in one place, the matrix.
- **User impact:** HR, Finance, Marketing seats.
- **Technical impact:** The four sites.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 2 to 3 days
- **Classification:** Confirmed
- **Confidence:** 4 of 5 findings answered are verified (F-CRM-016 since 19 November). Not yet verified: F-HR-025 (likely).
- **Acceptance criteria:** No authorisation decision compares a role name outside the permission layer.
- **Findings answered:** F-HR-013, F-MKT-010, F-HR-025, F-NAV-016, F-CRM-016 (added 19 November 2026) · **Follow-up session:** S01 — Security and authorization hardening

#### REC-058 — Fail closed, and tighten the outer defences

- **Category:** Security and Permissions
- **Current state:** On a cold start with the override table unreadable, compiled defaults re-grant what an administrator revoked; the content policy allows inline styles and any https image; the only password rule is eight characters; three tables lack row-level security; 40 functions are executable by the anonymous role; three sign-up and webhook routes rely on a one-time code, an unsigned development mode or one shared secret.
- **Evidence:** F-PLT-004, F-PLT-011, F-PLT-009, F-DB-008, F-DB-009, F-PLT-008, F-COM-014, F-COM-017.
- **Problem:** Each is a small opening; together they widen what a single mistake can expose.
- **Proposed change:** Refuse to serve permissions that could not be loaded; narrow the policy; add a common-password check; enable row-level security on the three tables; revoke anonymous execute where no public route needs it.
- **Business value:** Defence in depth around the working boundary.
- **User impact:** None directly.
- **Technical impact:** `src/lib/auth/permissions.ts`, `proxy.ts`, migrations for policies and grants.
- **Dependencies:** A per-function review before any revoke.
- **Risk:** Medium · **Priority:** P3 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** 7 of 8 findings answered are verified (F-COM-017 since 19 November). Not yet verified: F-PLT-008 (likely).
- **Acceptance criteria:** An unreadable override table yields an error, not the defaults; the advisor reports no table without row-level security.
- **Findings answered:** F-PLT-004, F-PLT-011, F-PLT-009, F-DB-008, F-DB-009, F-PLT-008, F-COM-014, F-COM-017 · **Follow-up session:** S01 — Security and authorization hardening

#### REC-059 — Write retention rules for sensitive stored content

- **Category:** Security and Permissions
- **Current state:** No retention or purge rule was found for tablet screen recordings; the outbox keeps the full rendered-email input, including pay and probation figures, for 90 days after sending.
- **Evidence:** F-COM-005, F-COM-015.
- **Problem:** Sensitive material is kept longer than anyone decided it should be.
- **Proposed change:** A stated period per content type, set by the owner, and a purge job that reports what it removed.
- **Business value:** Less sensitive data at rest.
- **User impact:** None directly.
- **Technical impact:** The recordings store, the outbox table, two scheduled jobs.
- **Dependencies:** An owner decision on the periods.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 3 to 4 days
- **Classification:** Confirmed
- **Confidence:** 1 of 2 findings answered are verified. Not yet verified: F-COM-005 (likely).
- **Acceptance criteria:** Each store has a written period and a job that enforces it.
- **Findings answered:** F-COM-005, F-COM-015 · **Follow-up session:** S01 — Security and authorization hardening

### 11. Code Quality and Maintainability

#### REC-060 — Validate every request body against a schema at the API boundary

- **Category:** Code Quality and Maintainability
- **Current state:** Validation is hand-written on both sides; the schema library is a dependency that nothing imports.
- **Evidence:** F-ENG-004, F-UXS-004.
- **Problem:** Each of 1,256 handlers decides for itself what a valid body is; a missing check reaches the database.
- **Proposed change:** One schema per mutating route, shared with its form; start with money, people and access routes.
- **Business value:** Bad input is refused at the door with a clear message.
- **User impact:** Everyone who submits a form.
- **Technical impact:** 833 mutating routes over time; the form kit.
- **Dependencies:** REC-061.
- **Risk:** Medium · **Priority:** P1 · **Complexity:** High · **Estimated effort:** 4 to 6 weeks, spread; 1 week for the money routes
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** Every money, people and access route parses its body with a schema; a test lists routes without one.
- **Findings answered:** F-ENG-004, F-UXS-004 · **Follow-up session:** S07 — API boundary — validation, errors, shared guards

#### REC-061 — One error shape, and status codes that do not depend on message text

- **Category:** Code Quality and Maintainability
- **Current state:** Status codes are chosen by matching error-message text; one cluster has three error shapes and another two.
- **Evidence:** F-ENG-005, F-CRM-007, F-RCT-013.
- **Problem:** Rewording a message changes the status code a screen relies on.
- **Proposed change:** Typed errors carrying their own status; one response helper.
- **Business value:** Screens can rely on what an error means.
- **User impact:** Indirect: clearer messages.
- **Technical impact:** A shared error module; route handlers over time.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** All 3 findings answered are verified.
- **Acceptance criteria:** No handler inspects message text to pick a status.
- **Findings answered:** F-ENG-005, F-CRM-007, F-RCT-013 · **Follow-up session:** S07 — API boundary — validation, errors, shared guards

#### REC-062 — One helper each for the employee id, the working day, the Cairo date and money rounding

- **Category:** Code Quality and Maintainability
- **Current state:** The employee-id normaliser is re-implemented in at least sixteen private copies; "is this a working day" in at least six places; the Cairo calendar-day helper is copied across modules; three rounding conventions for money disagree at half-piastre boundaries; a locked call-rate target is written as three literals.
- **Evidence:** F-HR-009, F-HR-008, F-HR-023, F-PAY-006, F-CRM-003.
- **Problem:** Two modules can disagree by a day or by a piastre, and a rule changed in one copy is not changed in the others.
- **Proposed change:** One exported helper each; replace the copies; a test forbids new private copies. The rounding rule itself is confirmed by the owner before the copies are merged.
- **Business value:** Days and amounts agree across payroll, attendance and leave.
- **User impact:** Indirect.
- **Technical impact:** The copies named in the findings.
- **Dependencies:** Owner confirmation of the rounding rule.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** 4 of 5 findings answered are verified. Not yet verified: F-PAY-006 (likely).
- **Acceptance criteria:** One definition of each; a search finds no private copy.
- **Findings answered:** F-HR-009, F-HR-008, F-HR-023, F-PAY-006, F-CRM-003 · **Follow-up session:** S11 — Technical debt — file splits, layering, dead code

#### REC-063 — Put the access check where a reader can see it: one wrapper in the route file

- **Category:** Code Quality and Maintainability
- **Current state:** 199 of 833 mutating routes assert their permission inside the service, not the route file; that includes about 40 payroll handlers, all 97 marketing and direct-order mutation routes and 34 recruitment handlers.
- **Evidence:** F-PAY-013, F-MKT-016, F-RCT-011, F-PLT-003. No mutating route was found without a server-side check.
- **Problem:** The check exists but cannot be confirmed by reading the route; a new route can forget it.
- **Proposed change:** A route wrapper that names the permission and resolves the caller; the service keeps its own check.
- **Business value:** Access can be reviewed route by route.
- **User impact:** None.
- **Technical impact:** The 199 route files.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 2 weeks, mechanical
- **Classification:** Confirmed
- **Confidence:** 4 of 5 findings answered are verified. Not yet verified: F-RCT-011 (likely).
- **Acceptance criteria:** Every mutating route declares its permission in the route file; the registry test reads it.
- **Findings answered:** F-PAY-013, F-MKT-016, F-RCT-011, F-PLT-003, F-SAL-013 · **Follow-up session:** S07 — API boundary — validation, errors, shared guards

#### REC-064 — Pay down the type and hook-warning debt where it is concentrated

- **Category:** Code Quality and Maintainability
- **Current state:** 178 uses of the untyped escape, 77 of them in the two CRM domains; 89 suppressed hook warnings.
- **Evidence:** F-ENG-006, F-ENG-007.
- **Problem:** The compiler cannot protect the code that reps use every day.
- **Proposed change:** Type the CRM boundary objects; resolve or justify each suppression.
- **Business value:** Fewer field-screen defects.
- **User impact:** Indirect.
- **Technical impact:** `src/lib/phoenix-crm/`, `src/lib/crm/`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** The count falls to an agreed number and a lint rule holds it.
- **Findings answered:** F-ENG-006, F-ENG-007 · **Follow-up session:** S11 — Technical debt — file splits, layering, dead code

### 12. Reporting and Analytics

#### REC-065 — A scheduled check that every sales reader agrees with the published closing

- **Category:** Reporting and Analytics
- **Current state:** Five readers compute sales from the fact rollup, not the closing. No scheduled truth check exists among the 50 scheduled routes.
- **Evidence:** F-SAL-001 (design VERIFIED at `sos-dashboard.ts:1-5`; a numeric difference was not measured).
- **Problem:** The owner's first rule is that Monthly Closing is the only source of sales and target figures. A reader that computes its own can show a different area figure, and nothing would raise it.
- **Proposed change:** First measure: for each published month, compare each reader with the closing and report the differences. Then either point the reader at the closing or record it as a deliberate exception. Weekly Sales, Marketing ROI and the Business Review pack stay the exceptions they are.
- **Business value:** The rule is proven, month by month, instead of assumed.
- **User impact:** Sales, Finance, CEO.
- **Technical impact:** The five readers; one scheduled comparison.
- **Dependencies:** None.
- **Risk:** Medium · **Priority:** P1 · **Complexity:** Medium · **Estimated effort:** 3 to 4 days to measure; the rest depends on the result
- **Classification:** Confirmed (Validation Required until 19 November)
- **Confidence:** 1 of 1 findings answered is verified (F-SAL-001 since 19 November).
- **Acceptance criteria:** A monthly report shows zero unexplained difference between each reader and the published closing.
- **Findings answered:** F-SAL-001 · **Follow-up session:** S06 — Sales truth and data consistency

#### REC-066 — Store the incentive figure a person was shown

- **Category:** Reporting and Analytics
- **Current state:** The incentive a person is shown is computed on read and stored nowhere; a rep's achievement may not read the published closing the way a manager's does.
- **Evidence:** F-PAY-007, F-PAY-008.
- **Problem:** What a person saw last month cannot be reproduced after a price fix or a restated closing.
- **Proposed change:** Snapshot the shown figure with its inputs at publish; confirm the rep and manager paths read the same source. The incentive scheme file itself is protected and is not touched.
- **Business value:** A disputed incentive can be answered with the figure that was shown.
- **User impact:** Reps, managers, Finance.
- **Technical impact:** `src/lib/incentives/` readers (not the protected scheme file); a migration.
- **Dependencies:** REC-065.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** 1 of 1 findings answered is verified. Refuted on 19 November, not counted: F-PAY-008.
- **Acceptance criteria:** A past month's shown figure can be read back unchanged.
- **Findings answered:** F-PAY-007, F-PAY-008 · **Follow-up session:** S06 — Sales truth and data consistency

#### REC-067 — Show the age of the data on every return-on-investment and dashboard page

- **Category:** Reporting and Analytics
- **Current state:** Whether every ROI page shows the age of its data was not confirmed.
- **Evidence:** F-MKT-014.
- **Problem:** A reader may take a stale figure as current.
- **Proposed change:** Check each page in a browser; add an "as of" line where missing.
- **Business value:** Readers know how fresh a figure is.
- **User impact:** Marketing, Finance, CEO.
- **Technical impact:** The ROI pages.
- **Dependencies:** A browser check.
- **Risk:** Low · **Priority:** P3 · **Complexity:** Low · **Estimated effort:** 1 to 2 days
- **Classification:** Proposed (Validation Required until 19 November; its only finding was refuted, so it stands as a proposal)
- **Confidence:** its only finding, F-MKT-014, was refuted on 19 November: every ROI page states how far its data reaches. One small gap remains, offered as a proposal: no page shows when the hourly rebuild last ran.
- **Acceptance criteria:** Every such page carries an "as of" time in Cairo local time.
- **Findings answered:** F-MKT-014 · **Follow-up session:** S09 — Interface standardization

#### REC-068 — Build every export on the one workbook kit

- **Category:** Reporting and Analytics
- **Current state:** 44 sales files build workbooks while 17 use the shared kit; recruitment has five separate document engines with no shared base.
- **Evidence:** F-SAL-007, F-RCT-006, F-RCT-002.
- **Problem:** Document identity and formatting are applied export by export and drift.
- **Proposed change:** Move exports to the kit as they are touched. The exports the owner exempted from the house identity stay exempt.
- **Business value:** Consistent documents at lower cost.
- **User impact:** Everyone who downloads a sheet.
- **Technical impact:** `src/lib/export/`, the 44 builders.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 3 weeks, spread
- **Classification:** Confirmed
- **Confidence:** 1 of 2 findings answered are verified. Not yet verified: F-RCT-006 (likely).
- **Acceptance criteria:** New exports use the kit (lint rule).
- **Findings answered:** F-RCT-006, F-RCT-002 · **Follow-up session:** S11 — Technical debt — file splits, layering, dead code

#### REC-069 — Keep the fingerprint of every uploaded sales file

- **Category:** Reporting and Analytics
- **Current state:** The fingerprint of an uploaded sales file is computed but never stored.
- **Evidence:** F-SAL-002.
- **Problem:** The same file can be loaded twice unnoticed, and a figure cannot be traced back to the file it came from.
- **Proposed change:** Store the fingerprint with the import; warn on a repeat; show the source file on the closing's audit view.
- **Business value:** Every sales figure traces to a file.
- **User impact:** The people who load sales files; Finance.
- **Technical impact:** The import service; one column (a migration).
- **Dependencies:** REC-008.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 1 to 2 days
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** A repeated file is flagged; each import row shows its file's fingerprint.
- **Findings answered:** F-SAL-002 · **Follow-up session:** S06 — Sales truth and data consistency

### 13. Mobile Experience

#### REC-070 — Measure the 35 pages with no phone treatment, and fix the ones that fail

- **Category:** Mobile Experience
- **Current state:** 35 pages show no table or phone treatment in the code graph. No page was measured in a browser in this audit.
- **Evidence:** F-UXS-016; `modules/ux-consistency.md`, section G.
- **Problem:** Those pages may scroll sideways at phone width, against the fits-the-screen rule.
- **Proposed change:** Measure each at 375 pixels wide; convert failures to the shared card view.
- **Business value:** Every page works on a phone browser.
- **User impact:** Reps and managers on phones.
- **Technical impact:** The 35 pages.
- **Dependencies:** A running interface.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Validation Required
- **Confidence:** 0 of 1 findings answered are verified. Not yet verified: F-UXS-016 (unverified).
- **Acceptance criteria:** Measured scroll width equals the viewport on all 35 at 375 pixels.
- **Findings answered:** F-UXS-016 · **Follow-up session:** S13 — Phone-width (web) experience

#### REC-071 — Harden the offline visit queue

- **Category:** Mobile Experience
- **Current state:** The offline visit queue has no service worker, a two-hour cap, and no queue for managers or place validations.
- **Evidence:** F-CRM-005.
- **Problem:** A rep without signal for longer than the cap, or a manager at any time, loses the entry.
- **Proposed change:** Decide the supported offline window with the owner; persist the queue until sent; extend it to manager entries and place validations; show what is waiting.
- **Business value:** No visit is lost to a bad connection.
- **User impact:** Reps, field managers.
- **Technical impact:** `src/components/phoenix-crm/` outbox files.
- **Dependencies:** An owner decision on the window (the 02:00 day rule is locked and stays).
- **Risk:** Medium · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 2 to 3 weeks
- **Classification:** Validation Required
- **Confidence:** 0 of 1 findings answered are verified. Not yet verified: F-CRM-005 (likely).
- **Acceptance criteria:** An entry made offline is sent on reconnect after any delay within the agreed window.
- **Findings answered:** F-CRM-005 · **Follow-up session:** S13 — Phone-width (web) experience

#### REC-072 — Break the very large phone forms into steps

- **Category:** Mobile Experience
- **Current state:** The direct-order and safety-report forms are very large single screens filled on a phone. Not measured.
- **Evidence:** F-MKT-015.
- **Problem:** Long single screens are slow and error-prone on a phone.
- **Proposed change:** Measure first; then step them with the one form design's wizard, which the safety form's parent already uses.
- **Business value:** Faster, safer entry in the field.
- **User impact:** Reps, reporters.
- **Technical impact:** The two forms.
- **Dependencies:** A running interface.
- **Risk:** Low · **Priority:** P3 · **Complexity:** Medium · **Estimated effort:** 1 week each
- **Classification:** Validation Required
- **Confidence:** 0 of 1 findings answered are verified. Not yet verified: F-MKT-015 (likely).
- **Acceptance criteria:** Each form passes a phone-width walk-through with no sideways scroll and saved progress between steps.
- **Findings answered:** F-MKT-015 · **Follow-up session:** S13 — Phone-width (web) experience

#### REC-073 — One phone-width helper and a width check for new pages

- **Category:** Mobile Experience
- **Current state:** No shared screen-width hook exists; width is read directly in a handful of files; two card helpers are used in 75 and 47 files.
- **Evidence:** `modules/ux-consistency.md`, section G; F-CRM-012.
- **Problem:** Each page decides its own breakpoint; a new page can ship without a phone layout.
- **Proposed change:** One helper; an end-to-end check that fails when a new page scrolls sideways at 375 pixels.
- **Business value:** The fits-the-screen rule is enforced, not remembered.
- **User impact:** Phone users.
- **Technical impact:** `src/components/ui/`, one end-to-end spec.
- **Dependencies:** REC-081.
- **Risk:** Low · **Priority:** P3 · **Complexity:** Low · **Estimated effort:** 3 to 4 days
- **Classification:** Proposed
- **Confidence:** No finding of its own; a proposal from the review as a whole.
- **Acceptance criteria:** The check runs on every listed page and fails on a deliberately broken one.
- **Findings answered:** none — a design proposal from the review itself · **Follow-up session:** S13 — Phone-width (web) experience

### 14. Automation Opportunities

#### REC-074 — Confirm whether automatic probation should cover every role

- **Category:** Automation Opportunities
- **Current state:** Automatic probation exists only for Medical Representatives.
- **Evidence:** F-HR-006 (UNVERIFIED whether this is intended at the audit; on 19 November the owner's rule — field roles only — is in the code, #369).
- **Problem:** Other joiners depend on someone opening a case by hand.
- **Proposed change:** Ask the owner; if intended for all, open the case from the hire hand-off for every role.
- **Business value:** No joiner misses probation tracking.
- **User impact:** HR, managers, joiners.
- **Technical impact:** `src/lib/probation/`, the hire hand-off.
- **Dependencies:** An owner decision; REC-027.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 2 to 3 days after the decision
- **Classification:** Confirmed (Validation Required until 19 November)
- **Confidence:** 1 of 1 findings answered is verified (F-HR-006 since 19 November).
- **Acceptance criteria:** The decision is recorded; the behaviour matches it.
- **Findings answered:** F-HR-006 · **Follow-up session:** S05 — Workflow and hand-off fixes

#### REC-075 — Reduce the mailbox work's dependence on a vendor's console pages

- **Category:** Automation Opportunities
- **Current state:** Mailbox provisioning drives a vendor console's pages with a headless browser, run without its sandbox inside the web container.
- **Evidence:** F-COM-019, F-COM-020.
- **Problem:** A layout change at the vendor breaks hiring and exit steps; a browser without its sandbox in the web container is a larger attack surface than needed.
- **Proposed change:** Run the robots in their own small worker with the sandbox on; add a daily self-test that reports a layout change before a real job meets it.
- **Business value:** Mailbox steps fail early and safely.
- **User impact:** HR.
- **Technical impact:** `src/lib/mailbox-*`, the console driver, a worker service.
- **Dependencies:** A hosting decision by the owner.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** High · **Estimated effort:** 2 weeks
- **Classification:** Proposed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** The web container launches no browser; the self-test reports daily.
- **Findings answered:** F-COM-019, F-COM-020 · **Follow-up session:** S04 — Notification and communication reliability

#### REC-076 — A nightly reconciliation of the hand-offs between modules

- **Category:** Automation Opportunities
- **Current state:** Hand-offs between modules are best-effort in several places, with no report of what did not arrive.
- **Evidence:** F-RCT-008, F-PAY-011, F-COM-003, F-HR-003; `PHOENIX_MODULE_DEPENDENCY_MAP.md`, missing connections.
- **Problem:** A missed hand-off is found only when a person complains.
- **Proposed change:** One nightly read-only report: joiners with no account, leavers with a live mailbox or device, approved claims in no run, completed resignations with an active employee, holds with no ledger row.
- **Business value:** Gaps are found the next morning.
- **User impact:** Super Admin, HR, Finance.
- **Technical impact:** One scheduled read-only job; one Needs You source.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Proposed
- **Confidence:** No finding of its own; a proposal from the review as a whole.
- **Acceptance criteria:** The report lists each seeded gap in a test and is empty on clean data.
- **Findings answered:** none — a design proposal from the review itself · **Follow-up session:** S14 — Operations, observability and housekeeping

#### REC-077 — Re-resolve pharmacy codes when the master changes

- **Category:** Automation Opportunities
- **Current state:** A pharmacy code is resolved once at capture and never again.
- **Evidence:** F-MKT-011.
- **Problem:** A request or order keeps an unresolved or outdated code after the master is corrected.
- **Proposed change:** Re-resolve unresolved rows when the master changes, and report what changed.
- **Business value:** Fewer manual corrections.
- **User impact:** Marketing and order-desk users.
- **Technical impact:** `src/lib/marketing-requests/` and the pharmacy code sync.
- **Dependencies:** REC-009.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 2 to 3 days
- **Classification:** Validation Required
- **Confidence:** 0 of 1 findings answered are verified. Not yet verified: F-MKT-011 (likely).
- **Acceptance criteria:** An unresolved row resolves after its code is added to the master.
- **Findings answered:** F-MKT-011 · **Follow-up session:** S06 — Sales truth and data consistency

### 15. Testing and Quality Assurance

#### REC-078 — Write behaviour tests for the money and access paths before refactoring anything

- **Category:** Testing and Quality Assurance
- **Current state:** 2,081 of 2,853 test files read source text; 535 import no application code.
- **Evidence:** F-ENG-010 (LIKELY as to effect; the counts are VERIFIED).
- **Problem:** A test that checks the wording of the code passes when behaviour breaks and fails when code is merely tidied — it blocks the file splits and protects little.
- **Proposed change:** For payroll run, deductions, disputes, collections, leave approval, hire and exit: tests that call the function and check the result. Retire a text test only when a behaviour test covers its rule; never weaken a lock test.
- **Business value:** Refactoring becomes safe; real regressions are caught.
- **User impact:** None directly.
- **Technical impact:** `tests/`, registered in `tests/run-tests.ts`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P1 · **Complexity:** High · **Estimated effort:** 3 to 4 weeks for the listed paths
- **Classification:** Validation Required
- **Confidence:** 0 of 1 findings answered are verified. Not yet verified: F-ENG-010 (likely).
- **Acceptance criteria:** Each listed path has a behaviour test that fails when its rule is broken on purpose.
- **Findings answered:** F-ENG-010 · **Follow-up session:** S12 — Testing and continuous integration

#### REC-079 — Cover the eleven domain folders no test names

- **Category:** Testing and Quality Assurance
- **Current state:** Eleven domain folders have no test that names them.
- **Evidence:** F-ENG-011.
- **Problem:** Changes there are unguarded.
- **Proposed change:** One behaviour test per folder on its main rule.
- **Business value:** A floor of coverage everywhere.
- **User impact:** None.
- **Technical impact:** The eleven folders.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Validation Required
- **Confidence:** 0 of 1 findings answered are verified. Not yet verified: F-ENG-011 (likely).
- **Acceptance criteria:** Every folder under `src/lib/` is named by at least one behaviour test.
- **Findings answered:** F-ENG-011 · **Follow-up session:** S12 — Testing and continuous integration

#### REC-080 — Test that the guard runs before the first write, not that it is written in the file

- **Category:** Testing and Quality Assurance
- **Current state:** The route-coverage test proves each route is declared and that a guard appears somewhere in its text.
- **Evidence:** F-PLT-002.
- **Problem:** A guard placed after a write, or in a branch, satisfies the test.
- **Proposed change:** A harness that calls each mutating route with no session and with a role lacking the permission, and expects refusal with no database write.
- **Business value:** Proof, not appearance, of the access boundary.
- **User impact:** None.
- **Technical impact:** `tests/`, the access registry.
- **Dependencies:** None. The route wrapper, when it arrives, makes the harness simpler.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** 2 of 2 findings answered are verified (F-PLT-013 since 19 November).
- **Acceptance criteria:** Every mutating route is exercised twice and refused twice.
- **Findings answered:** F-PLT-002, F-PLT-013 (added 19 November 2026) · **Follow-up session:** S12 — Testing and continuous integration

#### REC-081 — A parallel test runner and a per-role browser smoke

- **Category:** Testing and Quality Assurance
- **Current state:** The test runner is hand-rolled and serial; 23 end-to-end specs exist; this audit could not load a page.
- **Evidence:** F-ENG-012, F-ENG-015; coverage limit in `PHOENIX_AUDIT_PROGRESS.md`.
- **Problem:** The suite is slow, and nothing proves each role can sign in and reach its main pages.
- **Proposed change:** Shard-aware parallel running; a short browser smoke per role on its landing and three main pages at desktop and phone width.
- **Business value:** Faster feedback; a real check that roles can work.
- **User impact:** None directly.
- **Technical impact:** `tests/run-tests.ts`, `tests/e2e/`, the pipeline file.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P3 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** All 2 findings answered are verified.
- **Acceptance criteria:** The smoke runs for every role and fails when a landing page is broken on purpose.
- **Findings answered:** F-ENG-012, F-ENG-015 · **Follow-up session:** S12 — Testing and continuous integration

#### REC-082 — Report a failed production build without making it a gate again

- **Category:** Testing and Quality Assurance
- **Current state:** The release gate requires lint, typecheck and the test suite; the production build left the gate on 4 November 2026 by the owner's decision.
- **Evidence:** F-ENG-014.
- **Problem:** A change that typechecks but does not build is caught only when the host builds it; the old version keeps serving, silently.
- **Proposed change:** Keep the decision. Add a cheap alert when a `main` commit's deploy has not become the serving revision within a set time.
- **Business value:** A silent non-deploy is noticed.
- **User impact:** The owner.
- **Technical impact:** One scheduled check of the health endpoint's revision.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P2 · **Complexity:** Low · **Estimated effort:** 1 day
- **Classification:** Proposed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** A commit that fails to deploy raises one alert.
- **Findings answered:** F-ENG-014 · **Follow-up session:** S14 — Operations, observability and housekeeping

### 16. Scalability and Future Readiness

#### REC-083 — Move per-process state to shared state before a second instance is ever needed

- **Category:** Scalability and Future Readiness
- **Current state:** The drain's overlap guard, two rate limiters, the employee directory cache and the permission cache are per process.
- **Evidence:** F-COM-012, F-PLT-012, F-HR-021, F-PLT-004.
- **Problem:** With two instances, two drains can send the same message and a revoked permission can live on in one of them.
- **Proposed change:** A database-backed lock for the drain; shared counters; a cache-invalidation signal.
- **Business value:** The system can scale out without duplicate sends.
- **User impact:** None directly.
- **Technical impact:** The outbox drain, the rate limiters, two caches.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P3 · **Complexity:** Medium · **Estimated effort:** 1 week
- **Classification:** Confirmed
- **Confidence:** 3 of 3 findings answered are verified (F-HR-021 since 19 November).
- **Acceptance criteria:** Two instances run in a test; one drains.
- **Findings answered:** F-COM-012, F-PLT-012, F-HR-021 · **Follow-up session:** S04 — Notification and communication reliability

#### REC-084 — A registry of notification types

- **Category:** Scalability and Future Readiness
- **Current state:** 201 literal event types and 111 policy keys are spread across the code, with no registry.
- **Evidence:** F-COM-002.
- **Problem:** Nobody can list what the system sends, to whom and by which channel.
- **Proposed change:** One registry file; every send names a registered type; a screen lists them with their recipients and channels.
- **Business value:** The owner can see and govern every notice.
- **User impact:** Super Admin.
- **Technical impact:** `src/lib/notifications/`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P1 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** All 1 findings answered are verified.
- **Acceptance criteria:** A send with an unregistered type fails a test.
- **Findings answered:** F-COM-002 · **Follow-up session:** S04 — Notification and communication reliability

#### REC-085 — Make the attendance punch feed survive the loss of one machine

- **Category:** Scalability and Future Readiness
- **Current state:** The punch feed depends on one machine on the office network and one shared token.
- **Evidence:** F-HR-022; module HR-26.
- **Problem:** If that machine stops, attendance stops arriving and deductions are computed on missing punches.
- **Proposed change:** Confirm the set-up; add a "no punches received" alarm that holds deduction candidates for the affected days; rotate the token on a schedule.
- **Business value:** A feed outage does not turn into wrong deductions.
- **User impact:** HR, every employee.
- **Technical impact:** The local agent, its ingest route, the daily deduction job.
- **Dependencies:** Validation on site.
- **Risk:** Medium · **Priority:** P2 · **Complexity:** Medium · **Estimated effort:** 3 to 5 days
- **Classification:** Confirmed (Validation Required until 19 November)
- **Confidence:** 1 of 1 findings answered is verified (F-HR-022 since 19 November).
- **Acceptance criteria:** A simulated outage raises the alarm and produces no deduction candidate.
- **Findings answered:** F-HR-022 · **Follow-up session:** S14 — Operations, observability and housekeeping

#### REC-086 — Organise the documentation and scripts by reader

- **Category:** Scalability and Future Readiness
- **Current state:** 232 documents organised by incident; 299 scripts and 138 package scripts with no index; several comments and documents state numbers the code no longer matches.
- **Evidence:** F-ENG-018, F-ENG-017, F-HR-014, F-HR-019, F-HR-015, F-COM-013, F-CRM-011, F-SAL-012, F-MKT-013, F-NAV-014, F-NAV-017, F-NAV-018.
- **Problem:** A newcomer cannot find how a module works without reading its incident history.
- **Proposed change:** One page per module (what it does, its rules, its tables, its jobs) generated from the module rule files; a script index; fix the stale statements.
- **Business value:** The system can be understood by someone new.
- **User impact:** Maintainers.
- **Technical impact:** `docs/`, `scripts/`.
- **Dependencies:** None.
- **Risk:** Low · **Priority:** P3 · **Complexity:** Medium · **Estimated effort:** 1 to 2 weeks
- **Classification:** Confirmed
- **Confidence:** 8 of 9 findings answered are verified. Not yet verified: F-MKT-013 (unverified).
- **Acceptance criteria:** Every module in the inventory has a page; every script is listed with one line.
- **Findings answered:** F-ENG-018, F-ENG-017, F-HR-014, F-HR-019, F-HR-015, F-COM-013, F-CRM-011, F-SAL-012, F-MKT-013 · **Follow-up session:** S14 — Operations, observability and housekeeping

#### REC-087 — An archive rule for the large append-only tables

- **Category:** Scalability and Future Readiness
- **Current state:** The database is 3,833 MB over 559 tables; visits, punches, notifications and import rows only grow.
- **Evidence:** `modules/database.md`, section 2; F-DB-003.
- **Problem:** Read cost and backup time rise with every month kept in the hot tables.
- **Proposed change:** Measure growth per table for a quarter; then agree which tables move rows older than a set age to an archive that reports can still read.
- **Business value:** Stable performance as history grows.
- **User impact:** None directly.
- **Technical impact:** A growth report; later, partitioning or archive tables.
- **Dependencies:** REC-042; a quarter of measurements.
- **Risk:** Low · **Priority:** P3 · **Complexity:** Medium · **Estimated effort:** 2 days to measure; the rest after the decision
- **Classification:** Validation Required
- **Confidence:** No finding of its own; a proposal from the review as a whole.
- **Acceptance criteria:** A growth report exists and a decision is recorded per table.
- **Findings answered:** none — a design proposal from the review itself · **Follow-up session:** S10 — Performance optimization

## 5. Coverage — every finding and the recommendation that answers it

| Finding | Priority | Confidence | Title | Answered by |
| --- | --- | --- | --- | --- |
| F-PLT-001 | P2 | Verified | The public vacancy-count endpoint reads three whole tables on every call, with no rate limit and no cache | REC-046 |
| F-PLT-002 | P2 | Verified | The route-coverage test proves a guard is written in the file, not that it runs before the first write | REC-080 |
| F-PLT-003 | P2 | Verified | The service-role client is used at 2,671 call sites, so row-level security is not the working boundary | REC-063 |
| F-PLT-004 | P3 | Verified | On a cold start with the override table unreadable, the compiled defaults silently re-grant revoked permissions | REC-058 |
| F-PLT-005 | P3 | Verified | Two scheduled routes neither ping the dead-man's switch nor record a heartbeat | REC-049 |
| F-PLT-006 | P3 | Likely | Spreadsheet uploads pass on extension or declared type, with no check of the file's bytes | REC-056 |
| F-PLT-007 | P3 | Verified | Share-link passcodes from before the scrypt format still verify with an unsalted SHA-256 | REC-055 |
| F-PLT-008 | P3 | Likely | The WhatsApp sign-up route is unauthenticated and relies on the one-time code alone | REC-058 |
| F-PLT-009 | P3 | Verified | The only password rule on the application side is eight characters | REC-058 |
| F-PLT-010 | P3 | Verified | Three pieces of inert code in the security path, including a permission granted to nobody | REC-006 |
| F-PLT-011 | P3 | Verified | The content security policy allows inline styles and images from any https source | REC-058 |
| F-PLT-012 | P3 | Verified | The beacon and fallback rate limiters count per instance and reset at every deploy | REC-083 |
| F-PLT-013 | P3 | Verified | The access registry is not applied at run time and disagrees with the code in both directions | REC-080 |
| F-PLT-014 | P2 | Verified | Full page loads of the portal miss the usual first-byte and page-ready lines for more than half of loads; one in ten waits 8 to 11 seconds | REC-045 |
| F-PLT-015 | P3 | Verified | The page-time record keeps only portal and admin pages, so 173 of 533 pages, 106 of them office pages, are never timed | REC-045 |
| F-NAV-001 | P1 | Verified | The portal has two hand-maintained navigation lists that have drifted | REC-012 |
| F-NAV-002 | P2 | Verified | The Super Admin rail is 235 rows in 58 sections while the governing document says 47 | REC-013 |
| F-NAV-003 | P2 | Verified | The sidebar logo and the landing page disagree for several seats | REC-016 |
| F-NAV-004 | P2 | Verified | Monthly Closing is "alone" for some roles and inside a band for others | REC-013 |
| F-NAV-005 | P2 | Verified | About 19 destinations are listed more than once | REC-014 |
| F-NAV-006 | P2 | Verified | The same label points at different pages, and the same page carries different labels | REC-014 |
| F-NAV-007 | P2 | Verified | "Approvals Hub" names three different things, and the folder names are inverted | REC-015 |
| F-NAV-008 | P2 | Verified | Ten portal pages are orphaned mirrors of admin tools | REC-018 |
| F-NAV-009 | P2 | Likely | Admin and portal section ids collide | REC-012 |
| F-NAV-010 | P3 | Verified | The portal's badge switch is hand-written and covers 7 of 11 keys | REC-012 |
| F-NAV-011 | P2 | Likely | Deduction disputes are not a Needs You adapter | REC-031 |
| F-NAV-012 | P3 | Likely | Workflow Control names a registry module that does not exist | REC-005 |
| F-NAV-013 | P2 | Verified | Workflow Control and the architecture doc cover only part of the workflow estate | REC-005 |
| F-NAV-014 | P3 | Verified | The Needs You doc says 22 sources; the registry holds 26 | REC-018 |
| F-NAV-015 | P3 | Verified | `docs/navigation-restructure.md` is stale | REC-018 |
| F-NAV-016 | P3 | Verified | Finance Manager is both allowed and excluded on two rows | REC-057 |
| F-NAV-017 | P3 | Verified | The domain layer's comments say eleven; there are twelve | REC-018 |
| F-NAV-018 | P3 | Verified | A comment says the CEO lands on `/admin/sales-command` | REC-016 |
| F-NAV-019 | P3 | Verified | Two empty `field-crm` layouts remain | REC-006 |
| F-NAV-020 | P2 | Verified | Only the portal has breadcrumbs | REC-017 |
| F-NAV-021 | P3 | Verified | The HR rail repeats rows within itself | REC-014 |
| F-NAV-022 | P3 | Verified | Twenty-four pages are reachable only through an in-page link | REC-017 |
| F-HR-001 | P1 | Verified | The employee master keeps no change history beyond salary | REC-039 |
| F-HR-002 | P1 | Verified | Hire and edit are chains of independent writes with no compensation | REC-027 |
| F-HR-003 | P1 | Verified | "Complete a resignation" marks the record completed before the employee is changed | REC-028 |
| F-HR-004 | P2 | Likely | Nothing prevents two open resignations for one person | REC-028 |
| F-HR-005 | P2 | Verified | Probation runs on two data models joined by a best-effort mirror | REC-010 |
| F-HR-006 | P2 | Verified (19 Nov) | Automatic probation exists only for Medical Representatives | REC-074 |
| F-HR-007 | P2 | Verified | Leave is read directly from its table by about forty files, each with its own status set | REC-003 |
| F-HR-008 | P2 | Verified | "Is this a working day?" is implemented in at least six places | REC-062 |
| F-HR-009 | P2 | Verified | HR-id normalisation is re-implemented in at least sixteen private copies | REC-062 |
| F-HR-010 | P2 | Likely | Vacation approval writes the step before the request status check in the non-paid branch | REC-038 |
| F-HR-011 | P2 | Verified | Retention themes are replaced by delete-then-insert after the main update | REC-038 |
| F-HR-012 | P2 | Verified | One request runs about twenty-five unrelated daily jobs | REC-049 |
| F-HR-013 | P2 | Verified | Fingerprint-deduction decisions sit in the attendance module behind a role-name check | REC-057 |
| F-HR-014 | P3 | Verified | Eleven error messages send the user to a schema file that does not exist | REC-086 |
| F-HR-015 | P3 | Verified | The retention register's owning HR function is unassigned | REC-086 |
| F-HR-016 | P3 | Verified | Very large files carry whole modules | REC-004 |
| F-HR-017 | P2 | Verified | The same page is mounted three times and dead code is kept | REC-006 |
| F-HR-018 | P3 | Verified | Leave policy constants and one per-person exception are written into code | REC-003 |
| F-HR-019 | P3 | Verified | The leave closure checklist is stale | REC-086 |
| F-HR-020 | P3 | Verified | Whole-directory reads on single-record actions | REC-044 |
| F-HR-021 | P3 | Verified (19 Nov) | The employee directory cache is per process | REC-083 |
| F-HR-022 | P2 | Verified (19 Nov) | The punch feed depends on one machine and one shared token | REC-085 |
| F-HR-023 | P3 | Verified | The Cairo-calendar-day helper is copied across modules | REC-062 |
| F-HR-024 | P3 | Likely | Passing probation sets payroll eligibility and organogram visibility unconditionally | REC-010 |
| F-HR-025 | P3 | Likely | The employee edit route has no per-record scope check | REC-057 |
| F-RCT-001 | P1 | Verified | Oversized core files | REC-004 |
| F-RCT-002 | P2 | Verified | A second Chromium launcher beside the shared one | REC-068 |
| F-RCT-003 | P2 | Verified | Zoom requests have no timeout | REC-050 |
| F-RCT-004 | P2 | Verified | Interview calendar copy links never expire and the token lookup is not rate limited | REC-055 |
| F-RCT-005 | P2 | Verified | Candidate merge is a sequence of separate writes | REC-038 |
| F-RCT-006 | P2 | Likely | Five separate document engines with no shared document base | REC-068 |
| F-RCT-007 | P2 | Likely | The careers form and joining form size gates rely on headers or downstream checks | REC-056 |
| F-RCT-008 | P1 | Verified | Hand-off after the employee insert is best-effort with no reconciler | REC-027 |
| F-RCT-009 | P2 | Verified | Interview CV upload trusts the declared type and uses its own size number | REC-056 |
| F-RCT-010 | P2 | Likely | Acceptance can be blocked by the two vacancy models disagreeing | REC-034 |
| F-RCT-011 | P2 | Likely | 34 mutating handlers have no permission call in the route file | REC-063 |
| F-RCT-012 | P3 | Likely | Uploaded file type checks are declared-type only for hiring photos | REC-056 |
| F-RCT-013 | P3 | Verified | Two import paths and two error shapes in the recruitment API | REC-061 |
| F-RCT-014 | P3 | Likely | Near-duplicate handler families | REC-004 |
| F-RCT-015 | P3 | Verified (19 Nov) | Vacancy model difference is not stated on screens | REC-026 |
| F-RCT-016 | P3 | Verified | Email signature address is permanent and unmetered | REC-055 |
| F-PAY-001 | P1 | Verified | Downloading the bank-transfer files and finance sheets of a payroll run writes no audit row and has no rate limit | REC-054 |
| F-PAY-002 | P0 | Verified | Held-salary balances are rebuilt from a log row whose write is allowed to fail silently | REC-047 |
| F-PAY-003 | P1 | Verified | A deduction decision overwrites the previous one with no history row | REC-039 |
| F-PAY-004 | P2 | Likely | A deduction decision can overwrite a candidate that a publication locked a moment earlier | REC-038 |
| F-PAY-005 | P1 | Verified | A dispute decision is five or six separate writes, with the 'decided' event written last | REC-038 |
| F-PAY-006 | P2 | Likely | Three rounding conventions for money that disagree at half-piastre boundaries | REC-062 |
| F-PAY-007 | P2 | Verified | The incentive a person is shown is computed on read and stored nowhere | REC-066 |
| F-PAY-008 | P2 | Refuted (19 Nov) | A rep's incentive achievement may not read the published closing the way a manager's does | REC-066 |
| F-PAY-009 | P2 | Verified | Three producers write salary batches, and one approves outside the legacy workflow | REC-006 |
| F-PAY-010 | P2 | Likely | A replace-everything publish route is still live with no caller | REC-006 |
| F-PAY-011 | P2 | Likely | An expense approved after its payout month was published is picked up by no later run | REC-029 |
| F-PAY-012 | P2 | Verified | The payroll transition engine, publish, money rules and workbook builders sit in single very large files | REC-004 |
| F-PAY-013 | P3 | Verified | About 40 payroll handlers carry no guard in the route file — the guard is the service's first call | REC-063 |
| F-PAY-014 | P3 | Likely | Publish computes its figures before taking the claim, and a claim older than 15 minutes can be taken over | REC-038 |
| F-PAY-015 | P3 | Verified (19 Nov) | A second approve on an accepted expense claim re-runs the push to payroll | REC-035 |
| F-PAY-016 | P3 | Verified | A run can be cancelled in 'ready', after finance may already have executed the bank files | REC-035 |
| F-PAY-017 | P3 | Likely | Step saves write draft rows with no per-row version | REC-038 |
| F-SAL-001 | P1 | Verified (19 Nov) | Five readers compute sales from the fact rollup, not the closing — area figures can differ from the published month | REC-065 |
| F-SAL-002 | P2 | Verified | The fingerprint of an uploaded sales file is computed but never stored | REC-069 |
| F-SAL-003 | P2 | Verified | Three import front doors write the same tables, so each money rule must be wired three times | REC-008 |
| F-SAL-004 | P2 | Verified | Database calls inside loops on the mapping-save and address-heal paths — up to 2,000 in sequence | REC-044 |
| F-SAL-005 | P2 | Likely | About twelve overlapping indexes on the largest sales import table | REC-040 |
| F-SAL-006 | P3 | Likely | The public territory preview token is stored in clear and its lookup is not rate limited | REC-055 |
| F-SAL-007 | P2 | Verified | Many sales files over 1,500 lines; 44 files build workbooks while 17 use the shared kit | REC-004 |
| F-SAL-008 | P2 | Verified | The frozen legacy closing-sheet import still has its write functions, routes and pages | REC-006 |
| F-SAL-009 | P2 | Likely | Publishing a closing does not clear the Weekly Stock or Source of Sales dashboard caches | REC-030 |
| F-SAL-010 | P2 | Verified | The customer master is split across five folders, with nine separate name-folding functions | REC-009 |
| F-SAL-011 | P3 | Verified (19 Nov) | Concurrent readers can recompute the same heavy month | REC-046 |
| F-SAL-012 | P3 | Verified | A live route and its alarm are still named for a retired alert | REC-086 |
| F-SAL-013 | P3 | Verified | Same-origin protection is global, so per-route calls are inconsistent | REC-063 |
| F-SAL-014 | P3 | Verified (19 Nov) | The Production Planner's language choice is per browser while the stored title is always Arabic | REC-026 |
| F-CRM-001 | P2 | Verified | The retired vendor's sync, parity and scraper layer is still in the code and on two screens | REC-006 |
| F-CRM-002 | P2 | Likely | The visits report and export page the unified visits view with a range and an exact count, against the module's own rule | REC-046 |
| F-CRM-003 | P3 | Verified | The locked call-rate targets (AM 2, PM 10) are written as three separate literals | REC-062 |
| F-CRM-004 | P2 | Verified | CRM files of 2,100 to 4,800 lines; the visit save alone is about 556 lines | REC-004 |
| F-CRM-005 | P2 | Likely | The offline visit queue has no service worker, a two-hour cap and no queue for managers or place validations | REC-071 |
| F-CRM-006 | P2 | Likely | The older CRM week read builds large in-lists per request | REC-044 |
| F-CRM-007 | P3 | Verified | Three error shapes inside one cluster | REC-061 |
| F-CRM-008 | P2 | Verified | Two plan stores run side by side and eight or more modules read them | REC-007 |
| F-CRM-009 | P3 | Verified | Database writes awaited one at a time inside loops | REC-044 |
| F-CRM-010 | P2 | Likely | The visit-counting door leans on five cache tables, each with its own rebuild | REC-043 |
| F-CRM-011 | P3 | Verified | A file header describes a data source the file no longer uses | REC-086 |
| F-CRM-012 | P2 | Likely | The whole Phoenix CRM screen folder is client code sent to a phone browser | REC-045 |
| F-CRM-013 | P3 | Verified | Two flat folders of more than 150 files each | REC-004 |
| F-CRM-014 | P3 | Verified | Families of one-verb handlers that share one body shape | REC-004 |
| F-CRM-015 | P3 | Refuted (19 Nov) | A photo upload route with no caller in the web application | REC-006 |
| F-CRM-016 | P2 | Verified | The Early Birds decision is authorised by district scope only, so a Medical Rep and read-only managers can decide a district's pick | REC-057 |
| F-MKT-001 | P1 | Verified | The Report It submit route checks sign-in only, not the report permission | REC-051 |
| F-MKT-002 | P1 | Verified | Reading a patient safety report is not logged — the audit table has no reader or writer | REC-051 |
| F-MKT-003 | P2 | Verified | The Report It list takes an uncapped page size and selects every column | REC-046 |
| F-MKT-004 | P2 | Likely | A submitted safety report never changes status and notifies nobody | REC-033 |
| F-MKT-005 | P1 | Verified | Recording a direct-order collection reads, computes and writes the remainder with no lock or version check | REC-038 |
| F-MKT-006 | P2 | Likely | A marketing decision checks the status in application code before the write | REC-038 |
| F-MKT-007 | P2 | Verified | Three state machines — the workflow registry guards only four marketing actions | REC-005 |
| F-MKT-008 | P1 | Verified | Two service files of 10,785 and 9,200 lines hold the marketing and direct-order workflows | REC-004 |
| F-MKT-009 | P2 | Verified | The per-person read-all grant for safety reports is handed out by hand in SQL, with no screen and no audit row | REC-051 |
| F-MKT-010 | P3 | Verified | The ROI refresh route hard-codes two role names instead of a permission | REC-057 |
| F-MKT-011 | P2 | Likely | A pharmacy code is resolved once at capture and never again | REC-009, REC-077 |
| F-MKT-012 | P3 | Likely | Share-link tokens are stored in clear; only the passcode is hashed | REC-055 |
| F-MKT-013 | P3 | Unverified | Two live-sheet scripts are kept as documentation — the deployed copy was not compared | REC-086 |
| F-MKT-014 | P3 | Refuted (19 Nov) | Whether every ROI page shows the age of its data was not confirmed | REC-067 |
| F-MKT-015 | P3 | Likely | The direct-order and Report It forms are very large single screens filled on a phone — not measured | REC-072 |
| F-MKT-016 | P3 | Verified | All 97 marketing and direct-order mutation routes leave authorization to the service function | REC-063 |
| F-COM-001 | P1 | Likely | Approval-path emails for leave, offers, CEO approvals and interview invitations are sent directly, outside the outbox | REC-048 |
| F-COM-002 | P1 | Verified | There is no registry of notice types — 201 literal event types and 111 policy keys are spread across the code | REC-084 |
| F-COM-003 | P0 | Verified | The step that removes a leaver's mail app passwords cannot run — its controls were never calibrated | REC-052 |
| F-COM-004 | P1 | Verified | Any signed-in account can message any employee with company email, with no permission check and no rate limit | REC-053 |
| F-COM-005 | P2 | Likely | No retention or purge rule was found for tablet screen recordings | REC-059 |
| F-COM-006 | P2 | Likely | The recording upload buffers up to 256 MB in memory, twice, with no concurrency limit | REC-046 |
| F-COM-007 | P2 | Verified (19 Nov) | One mailbox route runs five robot jobs in series inside a single request | REC-049 |
| F-COM-008 | P2 | Likely | The daily notification route runs more than 22 jobs in one request with no step budget | REC-049 |
| F-COM-009 | P2 | Verified | Nine communication files over 1,000 lines mix queueing, rendering, policy and special cases | REC-004 |
| F-COM-010 | P2 | Verified | Outbound WhatsApp is outside the notification ledger | REC-048 |
| F-COM-011 | P2 | Verified | At least six separate comment and thread stores, each with its own tables and unread logic | REC-011 |
| F-COM-012 | P3 | Verified | The drain's overlap guard is per process, so two instances can both drain | REC-083 |
| F-COM-013 | P3 | Verified | Stale comments name a retired host and a retired email as current | REC-086 |
| F-COM-014 | P3 | Verified | The Telegram webhook accepts unsigned posts in development while local development reads production data | REC-058 |
| F-COM-015 | P3 | Verified | The outbox keeps the full rendered-email input, including pay and probation figures, for 90 days after sending | REC-059 |
| F-COM-016 | P2 | Likely | An email that fails five times stops for good, with no re-queue action and no alert for a single approval email | REC-031, REC-048 |
| F-COM-017 | P3 | Verified (19 Nov) | The Brevo webhook is protected by a shared bearer only — rotation and entropy not confirmed | REC-058 |
| F-COM-018 | P3 | Verified (19 Nov) | Large template editors, and a missing details placeholder silently drops the payload | REC-004 |
| F-COM-019 | P2 | Verified | Mailbox provisioning depends on a vendor console's page layout, with no API | REC-075 |
| F-COM-020 | P2 | Verified | The mailbox robots run a headless browser without its sandbox inside the web container | REC-075 |
| F-COM-021 | P3 | Verified | A tablet wipe has no second-person confirmation — confirm dialog and audit row not verified | REC-020 |
| F-COM-022 | P3 | Likely | Support-request attachments are stored as name, size and type only — the file itself is not uploaded on this route | REC-056 |
| F-COM-023 | P3 | Verified | Two identical mailbox gates, and a header comment that still names a removed role | REC-052 |
| F-COM-024 | P2 | Verified | Modules raise approval notices in three different ways | REC-032 |
| F-UXS-001 | P1 | Verified | No shared dialog primitive; about 60 hand-built overlays | REC-019 |
| F-UXS-002 | P1 | Verified | Destructive confirmation is browser `window.confirm`; one real confirm dialog exists | REC-020 |
| F-UXS-003 | P2 | Verified | Table layer fragmented; 157 files draw a raw `<table` with no shared shell | REC-021 |
| F-UXS-004 | P2 | Verified | `zod` is a dependency nobody imports; validation is hand-rolled on both sides | REC-060 |
| F-UXS-005 | P2 | Verified | Form accessibility wiring is thin | REC-022 |
| F-UXS-006 | P3 | Likely | Unsaved-changes protection exists in 6 files | REC-022 |
| F-UXS-007 | P2 | Verified | Page titles and breadcrumbs: metadata on 14 of 516 pages, no breadcrumbs | REC-017 |
| F-UXS-008 | P3 | Verified | No `not-found.tsx` | REC-023 |
| F-UXS-009 | P3 | Verified | Empty states hand-built per module | REC-024 |
| F-UXS-010 | P2 | Verified | Clickable non-interactive elements without keyboard support | REC-025 |
| F-UXS-011 | P2 | Verified | Type size and colour bypass the tokens at scale | REC-026 |
| F-UXS-012 | P2 | Verified | Date/number formatting is ad hoc beside the shared helpers | REC-026 |
| F-UXS-013 | P2 | Verified | Heavy client components in the shell and workspaces | REC-045 |
| F-UXS-014 | P3 | Verified | Action wording varies | REC-026 |
| F-UXS-015 | P3 | Likely | Dark mode is latent infrastructure | REC-026 |
| F-UXS-016 | P2 | Unverified | Phone width: 35 pages show no table or phone treatment in the code graph | REC-070 |
| F-UXS-017 | P2 | Verified | Overlapping primitives: badge, button, select, toast | REC-026 |
| F-UXS-018 | P3 | Verified | Positive record — the locked look is mechanically pinned (no action queued) | No action — a positive record |
| F-DB-001 | P1 | Verified | The employee key is not protected by the database | REC-037 |
| F-DB-002 | P1 | Verified | 156 snapshot schemas, and the first reach their 90-day limit on 24 November | REC-040 |
| F-DB-003 | P1 | Verified | Sequential scans dominate four hot tables | REC-042 |
| F-DB-004 | P2 | Verified | Slow and time-limit-breaching functions | REC-043 |
| F-DB-005 | P3 | Verified | 404 unused indexes and 12 duplicate index definitions | REC-040 |
| F-DB-006 | P3 | Verified | 41 foreign keys without a supporting index | REC-037 |
| F-DB-007 | P2 | Verified | 88 empty application tables | REC-040 |
| F-DB-008 | P3 | Verified | Three application tables without row-level security | REC-058 |
| F-DB-009 | P3 | Verified | 40 functions executable by the anonymous role | REC-058 |
| F-DB-010 | P2 | Verified | The repository cannot reproduce the production schema | REC-041 |
| F-DB-011 | P0 | Verified | No point-in-time recovery on a database that pays people | REC-036 |
| F-DB-012 | P3 | Verified | Two storage buckets accept any file type; one has no size limit | REC-056 |
| F-DB-013 | P2 | Verified | An active edge function with no source in the repository | REC-041 |
| F-ENG-001 | P1 | Verified | The largest files are too large to change safely | REC-004 |
| F-ENG-002 | P2 | Verified | Fifteen domain files import from the component layer | REC-002 |
| F-ENG-003 | P2 | Verified | 34 route and page files reach the database directly | REC-001 |
| F-ENG-004 | P1 | Verified | No schema validation at the API boundary | REC-060 |
| F-ENG-005 | P2 | Verified | Status codes are chosen by matching error-message text | REC-061 |
| F-ENG-006 | P3 | Verified | `any` is concentrated in the two CRM domains | REC-064 |
| F-ENG-007 | P2 | Verified | 89 suppressed React-hook warnings | REC-064 |
| F-ENG-008 | P2 | Likely | Nearly every component is a client component | REC-045 |
| F-ENG-009 | P2 | Verified | 11 error boundaries for 516 pages, and no not-found page | REC-023 |
| F-ENG-010 | P1 | Likely | Most tests pin source text, which blocks refactoring | REC-078 |
| F-ENG-011 | P2 | Likely | Eleven domain folders have no test that names them | REC-079 |
| F-ENG-012 | P3 | Verified | The test runner is hand-rolled and serial by construction | REC-081 |
| F-ENG-013 | P3 | Verified | A stray root `lib/` folder beside `src/lib/` | REC-002 |
| F-ENG-014 | P2 | Verified | The production build is not part of the release gate | REC-082 |
| F-ENG-015 | P3 | Verified | The CI definition is 1,349 lines, most of it narrative | REC-081 |
| F-ENG-016 | P2 | Verified | 63 loose SQL files sit beside the migrations folder | REC-041 |
| F-ENG-017 | P3 | Verified | 299 scripts and 138 package scripts with no index | REC-086 |
| F-ENG-018 | P3 | Verified | Documentation is organised by incident, not by reader | REC-086 |
| F-ENG-019 | P3 | Verified | Four outbound integrations have no timeout | REC-050 |

210 of 211 findings are answered. F-UXS-018 records something that works — the locked look is
pinned by tests — and needs no recommendation. 3 recommendations answer no single finding (REC-073, REC-076, REC-087); they come
from the review as a whole and are classified Proposed or Validation Required.

## 6. Limits every recommendation keeps

- **Nothing here removes a function.** Every retirement candidate is a decision record (DR-01 to DR-11 in
  `PHOENIX_FEATURE_PRESERVATION_MATRIX.md`) and stays as it is until the owner decides.
- **No audience is widened.** Where a recommendation touches access, it narrows, logs or relocates a check;
  it never opens a restricted function to more people.
- **The owner-locked rules are not open.** Monthly Closing as the only source of sales and target figures,
  with Weekly Sales, Marketing ROI and the Business Review pack as its three exceptions; the Office
  allocation rule; the 2026 incentive curve and the salary derivation formulas; the portal identity banner;
  the eleven navigation rulings; Marketing's own inbox; the fits-the-screen, square-edge, one-form and
  document-identity rules; and the decision of 4 November 2026 that the release gate is tests only.
- **Money is decided on its own screen.** Where a recommendation would change what a person is paid, owed
  or charged, the rule is the owner's to set on the payroll or finance screen; the recommendation covers
  only the mechanism.
- **Nothing was implemented.** Each recommendation is carried out, if approved, in the follow-up session
  named on it (`PHOENIX_FOLLOW_UP_SESSIONS.md`).
