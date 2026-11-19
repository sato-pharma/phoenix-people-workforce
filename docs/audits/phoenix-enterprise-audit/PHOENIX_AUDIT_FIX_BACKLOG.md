# Phoenix — audit fix backlog

**Audit date:** 13 November 2026 · **Baseline:** `origin/main` at `10e3a1486a6d7422940c555ad0ef7d1c05f6a118`.

Every problem found in this audit is queued here. **Nothing in this file was fixed.** Each record
was written when the problem was found, by the cluster review that found it, and is copied here in
full so this file stands alone.

## 1. How to read this file

- **Finding ID** — `F-<cluster>-NNN`, stable across every audit document.
- **Severity** — the reviewer's rating: Critical (a credible security hole, data-loss or
  money-integrity risk), High (a broken workflow, a major structural problem or high-impact debt),
  Medium (a real inconsistency or inefficiency), Low (a refinement).
- **Priority** — the order to act in: P0 critical, P1 high, P2 medium, P3 low. Priority follows
  severity except where the consolidation raised it; every raise is listed in
  `PHOENIX_60_PLUS_RECOMMENDATIONS.md`, section 2.
- **Confidence** — **VERIFIED**: the code or the database was read and the record cites it.
  **LIKELY**: strong evidence, and the record says what would confirm it. **UNVERIFIED**: needs a
  run, live data or a business answer, and the record says which. A LIKELY or UNVERIFIED record is a
  risk to check, not a confirmed defect.
- **Session** — the follow-up session that should take it; see `PHOENIX_FOLLOW_UP_SESSIONS.md`.
- **Status** — what `main` shows on 19 November 2026 (`PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`,
  section 4). "Re-checked 19 Nov" means the finding was read again on `main` at `cb31e8821`. "Worked on"
  and "its recommendation worked on" mean a commit names it; they were not re-checked and are not
  "fixed". Every finding was **Queued** at the audit.
- **Confidence REFUTED** (added 19 November) — re-checked and found not to be a defect; the record
  says why.

**Totals (19 November 2026):** 215 findings — Critical 0 · High 20 · Medium 109 · Low 86. Confidence: VERIFIED 165 · LIKELY 45 · UNVERIFIED 2 · REFUTED 3. Priority: P0 3 · P1 25 · P2 101 · P3 86.

**At the audit (13 November):** 211 findings — High 20 · Medium 107 · Low 84; VERIFIED 150 · LIKELY 46 · UNVERIFIED 15; P0 3 · P1 25 · P2 99 · P3 84. The difference is four new findings (F-CRM-016 and F-PLT-014, Medium; F-PLT-013 and F-PLT-015, Low), F-SAL-001 raised from LIKELY to VERIFIED, and the 15 UNVERIFIED findings settled: 10 VERIFIED, 3 REFUTED, 2 still UNVERIFIED.

**Severity and priority stay as rated on 13 November.** The continuation proposes these re-ratings, recorded in each finding's 19 November note and not yet counted above: F-RCT-015 and F-COM-018 to Medium; F-COM-007 to Low; F-PAY-008 to Low (latent); F-COM-017 to Information; F-SAL-014, F-CRM-015 and F-MKT-014 to Information (not defects).

**No finding is rated Critical.** No route was found that lets a signed-out visitor or the wrong
role read or change payroll, personal or sales data. The three P0 items are High-severity findings
raised because each is a credible loss of money records, of recovery, or of control over a leaver's
mail.

Every High-severity finding was re-read in the code or the database by the consolidating reviewer
before this file was written. Medium and Low findings carry the confidence their own reviewer gave
them and were spot-checked, not all re-read.

## 2. Register

| Finding | Priority | Severity | Class | Confidence | Title | Cluster | Complexity | Session | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-COM-003 | P0 | High | Security | VERIFIED | The step that removes a leaver's mail app passwords cannot run — its controls were never calibrated | Communication, mailboxes and devices | Medium | S01 | Fixed (#335) · re-checked 19 Nov |
| F-DB-011 | P0 | High | Reliability | VERIFIED | No point-in-time recovery on a database that pays people | Database | Low | S03 | Still holds · re-checked 19 Nov |
| F-PAY-002 | P0 | High | Reliability | VERIFIED | Held-salary balances are rebuilt from a log row whose write is allowed to fail silently | Payroll and money | Medium | S02 | Fixed (#312) · re-checked 19 Nov |
| F-COM-001 | P1 | High | Reliability | LIKELY | Approval-path emails for leave, offers, CEO approvals and interview invitations are sent directly, outside the outbox | Communication, mailboxes and devices | Medium | S04 | Partly fixed (#353) · re-checked 19 Nov |
| F-COM-002 | P1 | High | Architecture | VERIFIED | There is no registry of notice types — 201 literal event types and 111 policy keys are spread across the code | Communication, mailboxes and devices | High | S04 | Partly fixed (#357) · re-checked 19 Nov |
| F-COM-004 | P1 | Medium | Security | VERIFIED | Any signed-in account can message any employee with company email, with no permission check and no rate limit | Communication, mailboxes and devices | Low | S01 | Fixed (#316) · re-checked 19 Nov |
| F-DB-001 | P1 | High | Database | VERIFIED | The employee key is not protected by the database | Database | High | S03 | Partly fixed (#310, #328) · re-checked 19 Nov |
| F-DB-002 | P1 | Medium | Database / Reliability | VERIFIED | 156 snapshot schemas, and the first reach their 90-day limit on 24 November | Database | Low | S03 | Partly fixed (#319, #324) · re-checked 19 Nov |
| F-DB-003 | P1 | High | Performance | VERIFIED | Sequential scans dominate four hot tables | Database | Medium | S10 | Still holds · re-checked 19 Nov |
| F-ENG-001 | P1 | High | Architecture | VERIFIED | The largest files are too large to change safely | Engineering, tests and CI | High | S11 | Still holds · re-checked 19 Nov |
| F-ENG-004 | P1 | High | Security / Reliability | VERIFIED | No schema validation at the API boundary | Engineering, tests and CI | High | S07 | Still holds · re-checked 19 Nov |
| F-ENG-010 | P1 | High | Reliability | LIKELY | Most tests pin source text, which blocks refactoring | Engineering, tests and CI | High | S12 | Still holds · re-checked 19 Nov |
| F-HR-001 | P1 | High | Database / Reliability | VERIFIED | The employee master keeps no change history beyond salary | People and HR | Medium | S03 | Fixed (#309, #367) · re-checked 19 Nov |
| F-HR-002 | P1 | High | Reliability | VERIFIED | Hire and edit are chains of independent writes with no compensation | People and HR | High | S05 | Partly fixed (#360) · re-checked 19 Nov |
| F-HR-003 | P1 | High | Database / Reliability | VERIFIED | "Complete a resignation" marks the record completed before the employee is changed | People and HR | Medium | S05 | Partly fixed (#356) · re-checked 19 Nov |
| F-MKT-001 | P1 | Medium | Security | VERIFIED | The Report It submit route checks sign-in only, not the report permission | Marketing, orders and pharmacovigilance | Low | S01 | Fixed (#313) · re-checked 19 Nov |
| F-MKT-002 | P1 | High | Security | VERIFIED | Reading a patient safety report is not logged — the audit table has no reader or writer | Marketing, orders and pharmacovigilance | Low | S01 | Fixed (#313) · re-checked 19 Nov |
| F-MKT-005 | P1 | Medium | Database | VERIFIED | Recording a direct-order collection reads, computes and writes the remainder with no lock or version check | Marketing, orders and pharmacovigilance | Medium | S02 | Fixed (#333) · re-checked 19 Nov |
| F-MKT-008 | P1 | High | Code quality | VERIFIED | Two service files of 10,785 and 9,200 lines hold the marketing and direct-order workflows | Marketing, orders and pharmacovigilance | High | S11 | Still holds · re-checked 19 Nov |
| F-NAV-001 | P1 | High | Architecture | VERIFIED | The portal has two hand-maintained navigation lists that have drifted | Navigation, shell and action hubs | High | S08 | Still holds · re-checked 19 Nov |
| F-PAY-001 | P1 | High | Security | VERIFIED | Downloading the bank-transfer files and finance sheets of a payroll run writes no audit row and has no rate limit | Payroll and money | Low | S01 | Fixed (#318) · re-checked 19 Nov |
| F-PAY-003 | P1 | Medium | Database | VERIFIED | A deduction decision overwrites the previous one with no history row | Payroll and money | Low | S03 | Fixed (#309) · re-checked 19 Nov |
| F-PAY-005 | P1 | Medium | Reliability | VERIFIED | A dispute decision is five or six separate writes, with the 'decided' event written last | Payroll and money | High | S02 | Fixed (#333) · re-checked 19 Nov |
| F-RCT-001 | P1 | High | Code quality | VERIFIED | Oversized core files | Recruitment and hiring documents | High | S11 | Still holds · re-checked 19 Nov |
| F-RCT-008 | P1 | Medium | Integration | VERIFIED | Hand-off after the employee insert is best-effort with no reconciler | Recruitment and hiring documents | Medium | S05 | Fixed (#360) · re-checked 19 Nov |
| F-SAL-001 | P1 | High | Architecture / Integration | VERIFIED | Five readers compute sales from the fact rollup, not the closing — area figures can differ from the published month | Sales and closing | Medium | S06 | Partly fixed (#388) · re-checked 19 Nov |
| F-UXS-001 | P1 | High | UX / Architecture | VERIFIED | No shared dialog primitive; about 60 hand-built overlays | Interface consistency | Medium | S09 | Still holds · re-checked 19 Nov |
| F-UXS-002 | P1 | Medium | Code quality / UX / Architecture | VERIFIED | Destructive confirmation is browser `window.confirm`; one real confirm dialog exists | Interface consistency | Medium | S09 | Still holds · re-checked 19 Nov |
| F-COM-005 | P2 | Medium | Security | LIKELY | No retention or purge rule was found for tablet screen recordings | Communication, mailboxes and devices | Medium | S01 | Its recommendation worked on (REC-059 #321) · not re-checked |
| F-COM-006 | P2 | Medium | Performance | LIKELY | The recording upload buffers up to 256 MB in memory, twice, with no concurrency limit | Communication, mailboxes and devices | Medium | S10 | Queued · no change seen on main |
| F-COM-007 | P2 | Medium | Reliability | VERIFIED | One mailbox route runs five robot jobs in series inside a single request | Communication, mailboxes and devices | Medium | S04 | Partly fixed (#317, #354) · re-checked 19 Nov |
| F-COM-008 | P2 | Medium | Reliability | LIKELY | The daily notification route runs more than 22 jobs in one request with no step budget | Communication, mailboxes and devices | Medium | S04 | Its recommendation worked on (REC-049 #359) · not re-checked |
| F-COM-009 | P2 | Medium | Code quality | VERIFIED | Nine communication files over 1,000 lines mix queueing, rendering, policy and special cases | Communication, mailboxes and devices | High | S11 | Queued · no change seen on main |
| F-COM-010 | P2 | Medium | Integration | VERIFIED | Outbound WhatsApp is outside the notification ledger | Communication, mailboxes and devices | High | S04 | Its recommendation worked on (REC-048 #357, REC-048 #353) · not re-checked |
| F-COM-011 | P2 | Medium | Architecture | VERIFIED | At least six separate comment and thread stores, each with its own tables and unread logic | Communication, mailboxes and devices | High | S11 | Queued · no change seen on main |
| F-COM-016 | P2 | Medium | Functional | LIKELY | An email that fails five times stops for good, with no re-queue action and no alert for a single approval email | Communication, mailboxes and devices | Low | S05 | Its recommendation worked on (REC-031 #374, REC-048 #357, REC-048 #353) · not re-checked |
| F-COM-019 | P2 | Medium | Reliability | VERIFIED | Mailbox provisioning depends on a vendor console's page layout, with no API | Communication, mailboxes and devices | Medium | S04 | Its recommendation worked on (REC-075 #354) · not re-checked |
| F-COM-020 | P2 | Medium | Security | VERIFIED | The mailbox robots run a headless browser without its sandbox inside the web container | Communication, mailboxes and devices | Medium | S04 | Its recommendation worked on (REC-075 #354) · not re-checked |
| F-COM-024 | P2 | Medium | Integration | VERIFIED | Modules raise approval notices in three different ways | Communication, mailboxes and devices | High | S05 | Its recommendation worked on (REC-032 #380) · not re-checked |
| F-CRM-001 | P2 | Medium | Architecture | VERIFIED | The retired vendor's sync, parity and scraper layer is still in the code and on two screens | Phoenix CRM and field analytics | Medium | S11 | Queued · no change seen on main |
| F-CRM-002 | P2 | Medium | Performance | LIKELY | The visits report and export page the unified visits view with a range and an exact count, against the module's own rule | Phoenix CRM and field analytics | Medium | S10 | Queued · no change seen on main |
| F-CRM-004 | P2 | Medium | Code quality | VERIFIED | CRM files of 2,100 to 4,800 lines; the visit save alone is about 556 lines | Phoenix CRM and field analytics | High | S11 | Queued · no change seen on main |
| F-CRM-005 | P2 | Medium | Reliability | LIKELY | The offline visit queue has no service worker, a two-hour cap and no queue for managers or place validations | Phoenix CRM and field analytics | Medium | S13 | Queued · no change seen on main |
| F-CRM-006 | P2 | Medium | Performance | LIKELY | The older CRM week read builds large in-lists per request | Phoenix CRM and field analytics | Low | S10 | Queued · no change seen on main |
| F-CRM-008 | P2 | Medium | Architecture | VERIFIED | Two plan stores run side by side and eight or more modules read them | Phoenix CRM and field analytics | High | S06 | Its recommendation worked on (REC-007 #394) · not re-checked |
| F-CRM-010 | P2 | Medium | Architecture | LIKELY | The visit-counting door leans on five cache tables, each with its own rebuild | Phoenix CRM and field analytics | Low | S10 | Queued · no change seen on main |
| F-CRM-012 | P2 | Medium | Performance | LIKELY | The whole Phoenix CRM screen folder is client code sent to a phone browser | Phoenix CRM and field analytics | Medium | S10 | Queued · no change seen on main |
| F-CRM-016 | P2 | Medium | Security | VERIFIED | The Early Birds decision is authorised by district scope only, so a Medical Rep and read-only managers can decide a district's pick | Phoenix CRM and field analytics | Low | S01 | Queued · found 19 Nov |
| F-DB-004 | P2 | Medium | Performance / Reliability | VERIFIED | Slow and time-limit-breaching functions | Database | Medium | S10 | Queued · no change seen on main |
| F-DB-007 | P2 | Medium | Architecture | VERIFIED | 88 empty application tables | Database | Medium | S03 | Its recommendation worked on (REC-040 #348, REC-040 #344, REC-040 #340, REC-040 #324, REC-040 #319) · not re-checked |
| F-DB-010 | P2 | Medium | Reliability | VERIFIED | The repository cannot reproduce the production schema | Database | Medium | S03 | Worked on (#336) · not re-checked |
| F-DB-013 | P2 | Medium | Architecture / Security | VERIFIED | An active edge function with no source in the repository | Database | Low | S03 | Worked on (#340) · not re-checked |
| F-ENG-002 | P2 | Medium | Architecture | VERIFIED | Fifteen domain files import from the component layer | Engineering, tests and CI | Low | S11 | Queued · no change seen on main |
| F-ENG-003 | P2 | Medium | Architecture | VERIFIED | 34 route and page files reach the database directly | Engineering, tests and CI | Low | S11 | Queued · no change seen on main |
| F-ENG-005 | P2 | Medium | Code quality | VERIFIED | Status codes are chosen by matching error-message text | Engineering, tests and CI | Medium | S07 | Queued · no change seen on main |
| F-ENG-007 | P2 | Medium | Code quality | VERIFIED | 89 suppressed React-hook warnings | Engineering, tests and CI | Medium | S11 | Queued · no change seen on main |
| F-ENG-008 | P2 | Medium | Performance | LIKELY | Nearly every component is a client component | Engineering, tests and CI | Medium | S10 | Queued · no change seen on main |
| F-ENG-009 | P2 | Medium | UX / Reliability | VERIFIED | 11 error boundaries for 516 pages, and no not-found page | Engineering, tests and CI | Low | S09 | Queued · no change seen on main |
| F-ENG-011 | P2 | Medium | Reliability | LIKELY | Eleven domain folders have no test that names them | Engineering, tests and CI | Medium | S12 | Queued · no change seen on main |
| F-ENG-014 | P2 | Medium | Reliability | VERIFIED | The production build is not part of the release gate | Engineering, tests and CI | Low | S14 | Queued · no change seen on main |
| F-ENG-016 | P2 | Medium | Database | VERIFIED | 63 loose SQL files sit beside the migrations folder | Engineering, tests and CI | Low | S03 | Worked on (#340) · not re-checked |
| F-HR-004 | P2 | Medium | Database / Architecture | LIKELY | Nothing prevents two open resignations for one person | People and HR | Low | S05 | Its recommendation worked on (REC-028 #356) · not re-checked |
| F-HR-005 | P2 | Medium | Functional / Architecture | VERIFIED | Probation runs on two data models joined by a best-effort mirror | People and HR | High | S05 | Its recommendation worked on (REC-010 #372) · not re-checked |
| F-HR-006 | P2 | Medium | Functional / Architecture | VERIFIED | Automatic probation exists only for Medical Representatives | People and HR | Medium | S05 | Fixed (#369, owner decision) · re-checked 19 Nov |
| F-HR-007 | P2 | Medium | Code quality / Architecture | VERIFIED | Leave is read directly from its table by about forty files, each with its own status set | People and HR | High | S11 | Queued · no change seen on main |
| F-HR-008 | P2 | Medium | Code quality | VERIFIED | "Is this a working day?" is implemented in at least six places | People and HR | Medium | S11 | Queued · no change seen on main |
| F-HR-009 | P2 | Medium | Code quality / Database / Reliability | VERIFIED | HR-id normalisation is re-implemented in at least sixteen private copies | People and HR | Medium | S11 | Queued · no change seen on main |
| F-HR-010 | P2 | Medium | Database / Reliability | LIKELY | Vacation approval writes the step before the request status check in the non-paid branch | People and HR | Medium | S02 | Worked on (#333) · not re-checked |
| F-HR-011 | P2 | Medium | Database / Architecture / Reliability | VERIFIED | Retention themes are replaced by delete-then-insert after the main update | People and HR | Low | S02 | Worked on (#333) · not re-checked |
| F-HR-012 | P2 | Medium | Code quality / Architecture / Reliability | VERIFIED | One request runs about twenty-five unrelated daily jobs | People and HR | Medium | S04 | Worked on (#359) · not re-checked |
| F-HR-013 | P2 | Medium | Functional / Code quality / Architecture | VERIFIED | Fingerprint-deduction decisions sit in the attendance module behind a role-name check | People and HR | Low | S01 | Its recommendation worked on (REC-057 #320) · not re-checked |
| F-HR-017 | P2 | Medium | Functional / Code quality / Architecture | VERIFIED | The same page is mounted three times and dead code is kept | People and HR | Low | S11 | Queued · no change seen on main |
| F-HR-022 | P2 | Medium | Functional / Code quality / Reliability | VERIFIED | The punch feed depends on one machine and one shared token | People and HR | Low | S14 | Partly fixed (#317) · re-checked 19 Nov |
| F-MKT-003 | P2 | Medium | Security / Performance | VERIFIED | The Report It list takes an uncapped page size and selects every column | Marketing, orders and pharmacovigilance | Low | S10 | Queued · no change seen on main |
| F-MKT-004 | P2 | Medium | Functional | LIKELY | A submitted safety report never changes status and notifies nobody | Marketing, orders and pharmacovigilance | Medium | S05 | Its recommendation worked on (REC-033 #360, REC-033 #356) · not re-checked |
| F-MKT-006 | P2 | Medium | Reliability | LIKELY | A marketing decision checks the status in application code before the write | Marketing, orders and pharmacovigilance | Low | S02 | Worked on (#333) · not re-checked |
| F-MKT-007 | P2 | Medium | Architecture | VERIFIED | Three state machines — the workflow registry guards only four marketing actions | Marketing, orders and pharmacovigilance | High | S05 | Its recommendation worked on (REC-005 #360, REC-005 #356) · not re-checked |
| F-MKT-009 | P2 | Medium | Security | VERIFIED | The per-person read-all grant for safety reports is handed out by hand in SQL, with no screen and no audit row | Marketing, orders and pharmacovigilance | Medium | S01 | Fixed (#313) · re-checked 19 Nov |
| F-MKT-011 | P2 | Medium | Architecture | LIKELY | A pharmacy code is resolved once at capture and never again | Marketing, orders and pharmacovigilance | Medium | S06 | Worked on (#405) · not re-checked |
| F-NAV-002 | P2 | Medium | UX | VERIFIED | The Super Admin rail is 235 rows in 58 sections while the governing document says 47 | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-NAV-003 | P2 | Medium | Functional | VERIFIED | The sidebar logo and the landing page disagree for several seats | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-NAV-004 | P2 | Medium | Architecture | VERIFIED | Monthly Closing is "alone" for some roles and inside a band for others | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-NAV-005 | P2 | Medium | UX | VERIFIED | About 19 destinations are listed more than once | Navigation, shell and action hubs | Medium | S08 | Queued · no change seen on main |
| F-NAV-006 | P2 | Medium | UX | VERIFIED | The same label points at different pages, and the same page carries different labels | Navigation, shell and action hubs | Medium | S08 | Queued · no change seen on main |
| F-NAV-007 | P2 | Medium | UX / Code quality | VERIFIED | "Approvals Hub" names three different things, and the folder names are inverted | Navigation, shell and action hubs | Medium | S08 | Queued · no change seen on main |
| F-NAV-008 | P2 | Medium | Code quality | VERIFIED | Ten portal pages are orphaned mirrors of admin tools | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-NAV-009 | P2 | Medium | Architecture | LIKELY | Admin and portal section ids collide | Navigation, shell and action hubs | Medium | S08 | Queued · no change seen on main |
| F-NAV-011 | P2 | Medium | Integration | LIKELY | Deduction disputes are not a Needs You adapter | Navigation, shell and action hubs | Low | S05 | Its recommendation worked on (REC-031 #374) · not re-checked |
| F-NAV-013 | P2 | Medium | Architecture | VERIFIED | Workflow Control and the architecture doc cover only part of the workflow estate | Navigation, shell and action hubs | Medium | S05 | Its recommendation worked on (REC-005 #360, REC-005 #356) · not re-checked |
| F-NAV-020 | P2 | Medium | UX | VERIFIED | Only the portal has breadcrumbs | Navigation, shell and action hubs | Medium | S08 | Queued · no change seen on main |
| F-PAY-004 | P2 | Medium | Reliability | LIKELY | A deduction decision can overwrite a candidate that a publication locked a moment earlier | Payroll and money | Medium | S02 | Worked on (#333) · not re-checked |
| F-PAY-006 | P2 | Medium | Code quality | LIKELY | Three rounding conventions for money that disagree at half-piastre boundaries | Payroll and money | Medium | S11 | Queued · no change seen on main |
| F-PAY-007 | P2 | Medium | Architecture | VERIFIED | The incentive a person is shown is computed on read and stored nowhere | Payroll and money | High | S06 | Its recommendation worked on (REC-066 #401) · not re-checked |
| F-PAY-008 | P2 | Medium | Integration | REFUTED | A rep's incentive achievement may not read the published closing the way a manager's does | Payroll and money | Medium | S06 | Not a defect (checked in #401) · re-checked 19 Nov |
| F-PAY-009 | P2 | Medium | Architecture | VERIFIED | Three producers write salary batches, and one approves outside the legacy workflow | Payroll and money | Medium | S11 | Queued · no change seen on main |
| F-PAY-010 | P2 | Medium | Functional | LIKELY | A replace-everything publish route is still live with no caller | Payroll and money | Low | S11 | Queued · no change seen on main |
| F-PAY-011 | P2 | Medium | Integration | LIKELY | An expense approved after its payout month was published is picked up by no later run | Payroll and money | Low | S02 | Its recommendation worked on (REC-029 #337) · not re-checked |
| F-PAY-012 | P2 | Medium | Code quality | VERIFIED | The payroll transition engine, publish, money rules and workbook builders sit in single very large files | Payroll and money | High | S11 | Worked on (#337) · not re-checked |
| F-PLT-001 | P2 | Medium | Security / Performance | VERIFIED | The public vacancy-count endpoint reads three whole tables on every call, with no rate limit and no cache | Platform, access and operations | Low | S10 | Queued · no change seen on main |
| F-PLT-002 | P2 | Medium | Architecture / Security | VERIFIED | The route-coverage test proves a guard is written in the file, not that it runs before the first write | Platform, access and operations | Medium | S12 | Queued · no change seen on main |
| F-PLT-003 | P2 | Medium | Architecture / Security | VERIFIED | The service-role client is used at 2,671 call sites, so row-level security is not the working boundary | Platform, access and operations | High | S07 | Queued · no change seen on main |
| F-PLT-014 | P2 | Medium | Performance | VERIFIED | Full page loads of the portal miss the usual first-byte and page-ready lines for more than half of loads; one in ten waits 8 to 11 seconds | Platform, access and operations | Medium | S10 | Queued · found 19 Nov |
| F-RCT-002 | P2 | Medium | Architecture | VERIFIED | A second Chromium launcher beside the shared one | Recruitment and hiring documents | Low | S11 | Queued · no change seen on main |
| F-RCT-003 | P2 | Medium | Reliability | VERIFIED | Zoom requests have no timeout | Recruitment and hiring documents | Low | S05 | Its recommendation worked on (REC-050 #356) · not re-checked |
| F-RCT-004 | P2 | Medium | Security | VERIFIED | Interview calendar copy links never expire and the token lookup is not rate limited | Recruitment and hiring documents | Medium | S01 | Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked |
| F-RCT-005 | P2 | Medium | Database | VERIFIED | Candidate merge is a sequence of separate writes | Recruitment and hiring documents | High | S02 | Worked on (#333) · not re-checked |
| F-RCT-006 | P2 | Medium | Architecture | LIKELY | Five separate document engines with no shared document base | Recruitment and hiring documents | Medium | S11 | Queued · no change seen on main |
| F-RCT-007 | P2 | Medium | Reliability | LIKELY | The careers form and joining form size gates rely on headers or downstream checks | Recruitment and hiring documents | Low | S07 | Queued · no change seen on main |
| F-RCT-009 | P2 | Medium | Functional | VERIFIED | Interview CV upload trusts the declared type and uses its own size number | Recruitment and hiring documents | Low | S07 | Queued · no change seen on main |
| F-RCT-010 | P2 | Medium | Functional | LIKELY | Acceptance can be blocked by the two vacancy models disagreeing | Recruitment and hiring documents | Medium | S05 | Its recommendation worked on (REC-034 #382) · not re-checked |
| F-RCT-011 | P2 | Medium | Security | LIKELY | 34 mutating handlers have no permission call in the route file | Recruitment and hiring documents | Medium | S07 | Queued · no change seen on main |
| F-SAL-002 | P2 | Medium | Reliability | VERIFIED | The fingerprint of an uploaded sales file is computed but never stored | Sales and closing | Low | S06 | Its recommendation worked on (REC-069 #403) · not re-checked |
| F-SAL-003 | P2 | Medium | Architecture | VERIFIED | Three import front doors write the same tables, so each money rule must be wired three times | Sales and closing | High | S06 | Worked on (#395) · not re-checked |
| F-SAL-004 | P2 | Medium | Performance | VERIFIED | Database calls inside loops on the mapping-save and address-heal paths — up to 2,000 in sequence | Sales and closing | Medium | S10 | Queued · no change seen on main |
| F-SAL-005 | P2 | Medium | Database | LIKELY | About twelve overlapping indexes on the largest sales import table | Sales and closing | Low | S03 | Worked on (#344) · not re-checked |
| F-SAL-007 | P2 | Medium | Code quality | VERIFIED | Many sales files over 1,500 lines; 44 files build workbooks while 17 use the shared kit | Sales and closing | High | S11 | Queued · no change seen on main |
| F-SAL-008 | P2 | Medium | Code quality | VERIFIED | The frozen legacy closing-sheet import still has its write functions, routes and pages | Sales and closing | Medium | S11 | Queued · no change seen on main |
| F-SAL-009 | P2 | Medium | Integration | LIKELY | Publishing a closing does not clear the Weekly Stock or Source of Sales dashboard caches | Sales and closing | Low | S06 | Its recommendation worked on (REC-030 #400) · not re-checked |
| F-SAL-010 | P2 | Medium | Architecture | VERIFIED | The customer master is split across five folders, with nine separate name-folding functions | Sales and closing | Medium | S06 | Worked on (#396) · not re-checked |
| F-UXS-003 | P2 | Medium | Code quality / UX / Architecture | VERIFIED | Table layer fragmented; 157 files draw a raw `<table` with no shared shell | Interface consistency | High | S09 | Queued · no change seen on main |
| F-UXS-004 | P2 | Medium | Code quality / UX | VERIFIED | `zod` is a dependency nobody imports; validation is hand-rolled on both sides | Interface consistency | Medium | S07 | Queued · no change seen on main |
| F-UXS-005 | P2 | Medium | UX | VERIFIED | Form accessibility wiring is thin | Interface consistency | Medium | S09 | Queued · no change seen on main |
| F-UXS-007 | P2 | Medium | Code quality / UX | VERIFIED | Page titles and breadcrumbs: metadata on 14 of 516 pages, no breadcrumbs | Interface consistency | Medium | S08 | Queued · no change seen on main |
| F-UXS-010 | P2 | Medium | Code quality / UX | VERIFIED | Clickable non-interactive elements without keyboard support | Interface consistency | Low | S09 | Queued · no change seen on main |
| F-UXS-011 | P2 | Medium | Code quality / UX / Performance | VERIFIED | Type size and colour bypass the tokens at scale | Interface consistency | High | S09 | Queued · no change seen on main |
| F-UXS-012 | P2 | Medium | Code quality / UX / Performance | VERIFIED | Date/number formatting is ad hoc beside the shared helpers | Interface consistency | Medium | S09 | Queued · no change seen on main |
| F-UXS-013 | P2 | Medium | Code quality / UX / Performance | VERIFIED | Heavy client components in the shell and workspaces | Interface consistency | High | S10 | Queued · no change seen on main |
| F-UXS-016 | P2 | Medium | Code quality / UX | UNVERIFIED | Phone width: 35 pages show no table or phone treatment in the code graph | Interface consistency | Medium | S13 | Still unverified · 12 of 27 measured 19 Nov, all fit |
| F-UXS-017 | P2 | Medium | Code quality / UX | VERIFIED | Overlapping primitives: badge, button, select, toast | Interface consistency | Medium | S09 | Queued · no change seen on main |
| F-COM-012 | P3 | Low | Reliability | VERIFIED | The drain's overlap guard is per process, so two instances can both drain | Communication, mailboxes and devices | Low | S04 | Its recommendation worked on (REC-083 #355) · not re-checked |
| F-COM-013 | P3 | Low | Code quality | VERIFIED | Stale comments name a retired host and a retired email as current | Communication, mailboxes and devices | Low | S14 | Queued · no change seen on main |
| F-COM-014 | P3 | Low | Security | VERIFIED | The Telegram webhook accepts unsigned posts in development while local development reads production data | Communication, mailboxes and devices | Low | S01 | Worked on (#347) · not re-checked |
| F-COM-015 | P3 | Low | Database | VERIFIED | The outbox keeps the full rendered-email input, including pay and probation figures, for 90 days after sending | Communication, mailboxes and devices | Low | S01 | Its recommendation worked on (REC-059 #321) · not re-checked |
| F-COM-017 | P3 | Low | Integration | VERIFIED | The Brevo webhook is protected by a shared bearer only — rotation and entropy not confirmed | Communication, mailboxes and devices | Low | S01 | Fixed (#349) · re-checked 19 Nov |
| F-COM-018 | P3 | Low | UX | VERIFIED | Large template editors, and a missing details placeholder silently drops the payload | Communication, mailboxes and devices | Low | S11 | Partly fixed (#557) · re-checked 19 Nov |
| F-COM-021 | P3 | Low | Security | VERIFIED | A tablet wipe has no second-person confirmation — confirm dialog and audit row not verified | Communication, mailboxes and devices | Low | S09 | Queued · no change seen on main |
| F-COM-022 | P3 | Low | Functional | LIKELY | Support-request attachments are stored as name, size and type only — the file itself is not uploaded on this route | Communication, mailboxes and devices | Low | S07 | Queued · no change seen on main |
| F-COM-023 | P3 | Low | Code quality | VERIFIED | Two identical mailbox gates, and a header comment that still names a removed role | Communication, mailboxes and devices | Low | S01 | Its recommendation worked on (REC-052 #311) · not re-checked |
| F-CRM-003 | P3 | Low | Architecture | VERIFIED | The locked call-rate targets (AM 2, PM 10) are written as three separate literals | Phoenix CRM and field analytics | Low | S11 | Queued · no change seen on main |
| F-CRM-007 | P3 | Low | Architecture | VERIFIED | Three error shapes inside one cluster | Phoenix CRM and field analytics | Low | S07 | Queued · no change seen on main |
| F-CRM-009 | P3 | Low | Performance | VERIFIED | Database writes awaited one at a time inside loops | Phoenix CRM and field analytics | Low | S10 | Queued · no change seen on main |
| F-CRM-011 | P3 | Low | Code quality | VERIFIED | A file header describes a data source the file no longer uses | Phoenix CRM and field analytics | Low | S14 | Queued · no change seen on main |
| F-CRM-013 | P3 | Low | Code quality | VERIFIED | Two flat folders of more than 150 files each | Phoenix CRM and field analytics | Medium | S11 | Queued · no change seen on main |
| F-CRM-014 | P3 | Low | Architecture | VERIFIED | Families of one-verb handlers that share one body shape | Phoenix CRM and field analytics | Medium | S11 | Queued · no change seen on main |
| F-CRM-015 | P3 | Low | Integration | REFUTED | A photo upload route with no caller in the web application | Phoenix CRM and field analytics | Low | S11 | Not a defect · re-checked 19 Nov |
| F-DB-005 | P3 | Low | Database | VERIFIED | 404 unused indexes and 12 duplicate index definitions | Database | Low | S03 | Worked on (#340) · not re-checked |
| F-DB-006 | P3 | Low | Architecture / Performance | VERIFIED | 41 foreign keys without a supporting index | Database | Low | S03 | Worked on (#330) · not re-checked |
| F-DB-008 | P3 | Low | Security | VERIFIED | Three application tables without row-level security | Database | Low | S01 | Its recommendation worked on (REC-058 #327) · not re-checked |
| F-DB-009 | P3 | Low | Security / Reliability | VERIFIED | 40 functions executable by the anonymous role | Database | Low | S01 | Worked on (#350) · not re-checked |
| F-DB-012 | P3 | Low | Architecture / Security | VERIFIED | Two storage buckets accept any file type; one has no size limit | Database | Low | S07 | Queued · no change seen on main |
| F-ENG-006 | P3 | Low | Code quality | VERIFIED | `any` is concentrated in the two CRM domains | Engineering, tests and CI | Medium | S11 | Queued · no change seen on main |
| F-ENG-012 | P3 | Low | Reliability | VERIFIED | The test runner is hand-rolled and serial by construction | Engineering, tests and CI | Low | S12 | Queued · no change seen on main |
| F-ENG-013 | P3 | Low | Code quality | VERIFIED | A stray root `lib/` folder beside `src/lib/` | Engineering, tests and CI | Low | S11 | Queued · no change seen on main |
| F-ENG-015 | P3 | Low | Code quality | VERIFIED | The CI definition is 1,349 lines, most of it narrative | Engineering, tests and CI | Low | S12 | Queued · no change seen on main |
| F-ENG-017 | P3 | Low | Code quality | VERIFIED | 299 scripts and 138 package scripts with no index | Engineering, tests and CI | Low | S14 | Queued · no change seen on main |
| F-ENG-018 | P3 | Low | Code quality | VERIFIED | Documentation is organised by incident, not by reader | Engineering, tests and CI | Low | S14 | Queued · no change seen on main |
| F-ENG-019 | P3 | Low | Reliability | VERIFIED | Four outbound integrations have no timeout | Engineering, tests and CI | Low | S05 | Its recommendation worked on (REC-050 #356) · not re-checked |
| F-HR-014 | P3 | Low | Functional / Code quality | VERIFIED | Eleven error messages send the user to a schema file that does not exist | People and HR | Low | S14 | Queued · no change seen on main |
| F-HR-015 | P3 | Low | Functional / Code quality / Architecture | VERIFIED | The retention register's owning HR function is unassigned | People and HR | Low | S14 | Queued · no change seen on main |
| F-HR-016 | P3 | Low | Code quality / Architecture | VERIFIED | Very large files carry whole modules | People and HR | Medium | S11 | Queued · no change seen on main |
| F-HR-018 | P3 | Low | Functional / Code quality / Performance | VERIFIED | Leave policy constants and one per-person exception are written into code | People and HR | Low | S11 | Queued · no change seen on main |
| F-HR-019 | P3 | Low | Functional / Performance / Reliability | VERIFIED | The leave closure checklist is stale | People and HR | Low | S14 | Queued · no change seen on main |
| F-HR-020 | P3 | Low | Performance / Reliability | VERIFIED | Whole-directory reads on single-record actions | People and HR | Low | S10 | Queued · no change seen on main |
| F-HR-021 | P3 | Low | Code quality / Reliability | VERIFIED | The employee directory cache is per process | People and HR | Low | S04 | Fixed (#355) · re-checked 19 Nov |
| F-HR-023 | P3 | Low | Functional / Code quality / Security | VERIFIED | The Cairo-calendar-day helper is copied across modules | People and HR | Low | S11 | Queued · no change seen on main |
| F-HR-024 | P3 | Low | Functional / Security | LIKELY | Passing probation sets payroll eligibility and organogram visibility unconditionally | People and HR | Low | S05 | Its recommendation worked on (REC-010 #372) · not re-checked |
| F-HR-025 | P3 | Low | Security | LIKELY | The employee edit route has no per-record scope check | People and HR | Low | S01 | Its recommendation worked on (REC-057 #320) · not re-checked |
| F-MKT-010 | P3 | Low | Architecture / Security | VERIFIED | The ROI refresh route hard-codes two role names instead of a permission | Marketing, orders and pharmacovigilance | Low | S01 | Its recommendation worked on (REC-057 #320) · not re-checked |
| F-MKT-012 | P3 | Low | Security | LIKELY | Share-link tokens are stored in clear; only the passcode is hashed | Marketing, orders and pharmacovigilance | Medium | S01 | Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked |
| F-MKT-013 | P3 | Low | Reliability | UNVERIFIED | Two live-sheet scripts are kept as documentation — the deployed copy was not compared | Marketing, orders and pharmacovigilance | — | S14 | Still unverified · re-checked 19 Nov |
| F-MKT-014 | P3 | Low | UX | REFUTED | Whether every ROI page shows the age of its data was not confirmed | Marketing, orders and pharmacovigilance | — | S09 | Not a defect · re-checked 19 Nov |
| F-MKT-015 | P3 | Low | UX | LIKELY | The direct-order and Report It forms are very large single screens filled on a phone — not measured | Marketing, orders and pharmacovigilance | — | S13 | Queued · no change seen on main |
| F-MKT-016 | P3 | Low | Architecture | VERIFIED | All 97 marketing and direct-order mutation routes leave authorization to the service function | Marketing, orders and pharmacovigilance | — | S07 | Queued · no change seen on main |
| F-NAV-010 | P3 | Low | Code quality | VERIFIED | The portal's badge switch is hand-written and covers 7 of 11 keys | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-NAV-012 | P3 | Low | Architecture | LIKELY | Workflow Control names a registry module that does not exist | Navigation, shell and action hubs | Low | S05 | Its recommendation worked on (REC-005 #360, REC-005 #356) · not re-checked |
| F-NAV-014 | P3 | Low | Code quality | VERIFIED | The Needs You doc says 22 sources; the registry holds 26 | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-NAV-015 | P3 | Low | Code quality | VERIFIED | `docs/navigation-restructure.md` is stale | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-NAV-016 | P3 | Low | Security | VERIFIED | Finance Manager is both allowed and excluded on two rows | Navigation, shell and action hubs | Low | S01 | Its recommendation worked on (REC-057 #320) · not re-checked |
| F-NAV-017 | P3 | Low | Code quality | VERIFIED | The domain layer's comments say eleven; there are twelve | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-NAV-018 | P3 | Low | Code quality | VERIFIED | A comment says the CEO lands on `/admin/sales-command` | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-NAV-019 | P3 | Low | Code quality | VERIFIED | Two empty `field-crm` layouts remain | Navigation, shell and action hubs | Low | S11 | Queued · no change seen on main |
| F-NAV-021 | P3 | Low | UX | VERIFIED | The HR rail repeats rows within itself | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-NAV-022 | P3 | Low | UX | VERIFIED | Twenty-four pages are reachable only through an in-page link | Navigation, shell and action hubs | Low | S08 | Queued · no change seen on main |
| F-PAY-013 | P3 | Low | Architecture | VERIFIED | About 40 payroll handlers carry no guard in the route file — the guard is the service's first call | Payroll and money | Medium | S07 | Queued · no change seen on main |
| F-PAY-014 | P3 | Low | Reliability | LIKELY | Publish computes its figures before taking the claim, and a claim older than 15 minutes can be taken over | Payroll and money | Low | S02 | Its recommendation worked on (REC-038 #333) · not re-checked |
| F-PAY-015 | P3 | Low | Functional | VERIFIED | A second approve on an accepted expense claim re-runs the push to payroll | Payroll and money | Low | S02 | Fixed (#315) · re-checked 19 Nov |
| F-PAY-016 | P3 | Low | Functional | VERIFIED | A run can be cancelled in 'ready', after finance may already have executed the bank files | Payroll and money | Low | S02 | Worked on (#343, #341, #315) · not re-checked |
| F-PAY-017 | P3 | Low | Database | LIKELY | Step saves write draft rows with no per-row version | Payroll and money | Medium | S02 | Its recommendation worked on (REC-038 #333) · not re-checked |
| F-PLT-004 | P3 | Low | Security | VERIFIED | On a cold start with the override table unreadable, the compiled defaults silently re-grant revoked permissions | Platform, access and operations | Low | S01 | Fixed (#327) · re-checked 19 Nov |
| F-PLT-005 | P3 | Low | Reliability | VERIFIED | Two scheduled routes neither ping the dead-man's switch nor record a heartbeat | Platform, access and operations | Low | S04 | Its recommendation worked on (REC-049 #359) · not re-checked |
| F-PLT-006 | P3 | Low | Security | LIKELY | Spreadsheet uploads pass on extension or declared type, with no check of the file's bytes | Platform, access and operations | Low | S07 | Queued · no change seen on main |
| F-PLT-007 | P3 | Low | Security | VERIFIED | Share-link passcodes from before the scrypt format still verify with an unsalted SHA-256 | Platform, access and operations | Low | S01 | Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked |
| F-PLT-008 | P3 | Low | Security | LIKELY | The WhatsApp sign-up route is unauthenticated and relies on the one-time code alone | Platform, access and operations | Low | S01 | Worked on (#345) · not re-checked |
| F-PLT-009 | P3 | Low | Security | VERIFIED | The only password rule on the application side is eight characters | Platform, access and operations | Low | S01 | Its recommendation worked on (REC-058 #327) · not re-checked |
| F-PLT-010 | P3 | Low | Code quality | VERIFIED | Three pieces of inert code in the security path, including a permission granted to nobody | Platform, access and operations | Low | S11 | Queued · no change seen on main |
| F-PLT-011 | P3 | Low | Security | VERIFIED | The content security policy allows inline styles and images from any https source | Platform, access and operations | Medium | S01 | Worked on (#342) · not re-checked |
| F-PLT-012 | P3 | Low | Reliability | VERIFIED | The beacon and fallback rate limiters count per instance and reset at every deploy | Platform, access and operations | — | S04 | Worked on (#355) · not re-checked |
| F-PLT-013 | P3 | Low | Security / Documentation | VERIFIED | The access registry is not applied at run time and disagrees with the code in both directions | Platform, access and operations | Low | S12 | Queued · found 19 Nov |
| F-PLT-015 | P3 | Low | Observability | VERIFIED | The page-time record keeps only portal and admin pages, so 173 of 533 pages, 106 of them office pages, are never timed | Platform, access and operations | Low | S14 | Queued · found 19 Nov |
| F-RCT-012 | P3 | Low | Security | LIKELY | Uploaded file type checks are declared-type only for hiring photos | Recruitment and hiring documents | Low | S07 | Queued · no change seen on main |
| F-RCT-013 | P3 | Low | Code quality | VERIFIED | Two import paths and two error shapes in the recruitment API | Recruitment and hiring documents | Low | S07 | Queued · no change seen on main |
| F-RCT-014 | P3 | Low | Architecture | LIKELY | Near-duplicate handler families | Recruitment and hiring documents | Low | S11 | Queued · no change seen on main |
| F-RCT-015 | P3 | Low | Functional | VERIFIED | Vacancy model difference is not stated on screens | Recruitment and hiring documents | Low | S09 | Still holds · re-checked 19 Nov |
| F-RCT-016 | P3 | Low | Security | VERIFIED | Email signature address is permanent and unmetered | Recruitment and hiring documents | Low | S01 | Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked |
| F-SAL-006 | P3 | Low | Security | LIKELY | The public territory preview token is stored in clear and its lookup is not rate limited | Sales and closing | Low | S01 | Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked |
| F-SAL-011 | P3 | Low | Reliability | VERIFIED | Concurrent readers can recompute the same heavy month | Sales and closing | Low | S10 | Fixed (#542) · re-checked 19 Nov |
| F-SAL-012 | P3 | Low | Code quality | VERIFIED | A live route and its alarm are still named for a retired alert | Sales and closing | Low | S14 | Queued · no change seen on main |
| F-SAL-013 | P3 | Low | Code quality | VERIFIED | Same-origin protection is global, so per-route calls are inconsistent | Sales and closing | Low | S07 | Queued · no change seen on main |
| F-SAL-014 | P3 | Low | Functional / UX | VERIFIED | The Production Planner's language choice is per browser while the stored title is always Arabic | Sales and closing | — | S09 | Not a defect (owner rule) · re-checked 19 Nov |
| F-UXS-006 | P3 | Low | UX | LIKELY | Unsaved-changes protection exists in 6 files | Interface consistency | Medium | S09 | Queued · no change seen on main |
| F-UXS-008 | P3 | Low | Code quality / UX | VERIFIED | No `not-found.tsx` | Interface consistency | Low | S09 | Queued · no change seen on main |
| F-UXS-009 | P3 | Low | Code quality / UX | VERIFIED | Empty states hand-built per module | Interface consistency | Low | S09 | Queued · no change seen on main |
| F-UXS-014 | P3 | Low | Code quality / UX | VERIFIED | Action wording varies | Interface consistency | Low | S09 | Queued · no change seen on main |
| F-UXS-015 | P3 | Low | Code quality / UX | LIKELY | Dark mode is latent infrastructure | Interface consistency | Medium | S09 | Queued · no change seen on main |
| F-UXS-018 | P3 | Low | UX | VERIFIED | Positive record — the locked look is mechanically pinned (no action queued) | Interface consistency | — | S09 | Queued · no change seen on main |

## 3. Findings by session

| Session | Findings |
| --- | --- |
| S01 — Security and authorization hardening | F-PLT-004, F-PLT-007, F-PLT-008, F-PLT-009, F-PLT-011, F-NAV-016, F-HR-013, F-HR-025, F-RCT-004, F-RCT-016, F-PAY-001, F-SAL-006, F-MKT-001, F-MKT-002, F-MKT-009, F-MKT-010, F-MKT-012, F-COM-003, F-COM-004, F-COM-005, F-COM-014, F-COM-015, F-COM-017, F-COM-023, F-DB-008, F-DB-009, F-CRM-016 |
| S02 — Money integrity — payroll, deductions, disputes, collections | F-HR-010, F-HR-011, F-RCT-005, F-PAY-002, F-PAY-004, F-PAY-005, F-PAY-011, F-PAY-014, F-PAY-015, F-PAY-016, F-PAY-017, F-MKT-005, F-MKT-006 |
| S03 — Database integrity and recovery | F-HR-001, F-PAY-003, F-SAL-005, F-DB-001, F-DB-002, F-DB-005, F-DB-006, F-DB-007, F-DB-010, F-DB-011, F-DB-013, F-ENG-016 |
| S04 — Notification and communication reliability | F-PLT-005, F-PLT-012, F-HR-012, F-HR-021, F-COM-001, F-COM-002, F-COM-007, F-COM-008, F-COM-010, F-COM-012, F-COM-019, F-COM-020 |
| S05 — Workflow and hand-off fixes | F-NAV-011, F-NAV-012, F-NAV-013, F-HR-002, F-HR-003, F-HR-004, F-HR-005, F-HR-006, F-HR-024, F-RCT-003, F-RCT-008, F-RCT-010, F-MKT-004, F-MKT-007, F-COM-016, F-COM-024, F-ENG-019 |
| S06 — Sales truth and data consistency | F-PAY-007, F-PAY-008, F-SAL-001, F-SAL-002, F-SAL-003, F-SAL-009, F-SAL-010, F-CRM-008, F-MKT-011 |
| S07 — API boundary — validation, errors, shared guards | F-PLT-003, F-PLT-006, F-RCT-007, F-RCT-009, F-RCT-011, F-RCT-012, F-RCT-013, F-PAY-013, F-SAL-013, F-CRM-007, F-MKT-016, F-COM-022, F-UXS-004, F-DB-012, F-ENG-004, F-ENG-005 |
| S08 — Navigation restructuring | F-NAV-001, F-NAV-002, F-NAV-003, F-NAV-004, F-NAV-005, F-NAV-006, F-NAV-007, F-NAV-008, F-NAV-009, F-NAV-010, F-NAV-014, F-NAV-015, F-NAV-017, F-NAV-018, F-NAV-020, F-NAV-021, F-NAV-022, F-UXS-007 |
| S09 — Interface standardization | F-RCT-015, F-SAL-014, F-MKT-014, F-COM-021, F-UXS-001, F-UXS-002, F-UXS-003, F-UXS-005, F-UXS-006, F-UXS-008, F-UXS-009, F-UXS-010, F-UXS-011, F-UXS-012, F-UXS-014, F-UXS-015, F-UXS-017, F-UXS-018, F-ENG-009 |
| S10 — Performance optimization | F-PLT-001, F-HR-020, F-SAL-004, F-SAL-011, F-CRM-002, F-CRM-006, F-CRM-009, F-CRM-010, F-CRM-012, F-MKT-003, F-COM-006, F-UXS-013, F-DB-003, F-DB-004, F-ENG-008, F-PLT-014 |
| S11 — Technical debt — file splits, layering, dead code | F-PLT-010, F-NAV-019, F-HR-007, F-HR-008, F-HR-009, F-HR-016, F-HR-017, F-HR-018, F-HR-023, F-RCT-001, F-RCT-002, F-RCT-006, F-RCT-014, F-PAY-006, F-PAY-009, F-PAY-010, F-PAY-012, F-SAL-007, F-SAL-008, F-CRM-001, F-CRM-003, F-CRM-004, F-CRM-013, F-CRM-014, F-CRM-015, F-MKT-008, F-COM-009, F-COM-011, F-COM-018, F-ENG-001, F-ENG-002, F-ENG-003, F-ENG-006, F-ENG-007, F-ENG-013 |
| S12 — Testing and continuous integration | F-PLT-002, F-ENG-010, F-ENG-011, F-ENG-012, F-ENG-015, F-PLT-013 |
| S13 — Phone-width (web) experience | F-CRM-005, F-MKT-015, F-UXS-016 |
| S14 — Operations, observability and housekeeping | F-HR-014, F-HR-015, F-HR-019, F-HR-022, F-SAL-012, F-CRM-011, F-MKT-013, F-COM-013, F-ENG-014, F-ENG-017, F-ENG-018, F-PLT-015 |

## 4. Full records

Each record below is the finding as written at discovery, with its files, evidence, root cause, fix, side effects, acceptance criteria and regression tests. **Discovery time for all records: 13 November 2026, between 14:03 and 14:27 Cairo, as each cluster record was written. Status of all records: Queued — nothing was fixed in this audit.**

### Platform, access and operations — `modules/platform.md`

#### F-PLT-001 — The public vacancy-count endpoint reads three whole tables on every call, with no rate limit and no cache

**Priority** P2 · **Severity** Medium · **Class** Security / Performance · **Confidence** VERIFIED · **Complexity** Low · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

**Files:** `app/api/public/apply/counts/route.ts:100-130` (reads), `:75-97` (CORS, no cache header).
**Description:** `GET /api/public/apply/counts` is public, takes no session and no token, has no rate limit and no cache, and on every call reads every row of the candidates, requisitions and applications tables through `fetchAllRows` (paged by id) before aggregating.
**Evidence:** `Promise.all` of three `fetchAll` calls at lines 119-125; the file contains no `assertApiRateLimit`, no memoisation and no `Cache-Control`. Compare the sibling `POST /api/public/apply`, which has reCAPTCHA and a per-address limit.
**Root cause:** the endpoint was written as aggregate-only and "harmless", but aggregate output still costs full-table reads.
**Business impact:** an unauthenticated caller (or a misbehaving website embed) can drive repeated whole-pool reads against the production database; the pool grows with every applicant. Slows recruitment and every other module on the same Supabase project.
**Recommended fix:** cache the aggregate in process for a few minutes (the data changes slowly), add a per-address limiter with the existing `assertApiRateLimit`, and push the aggregation into SQL.
**Possible side effects:** the website's counts lag by the cache window.
**Complexity:** Low. **Acceptance:** repeated calls inside the window cause no table reads; a burst from one address answers 429; counts identical to today within the window.
**Regression tests needed:** route test with a stubbed reader counting calls; limiter test.

#### F-PLT-002 — The route-coverage test proves a guard is written in the file, not that it runs before the first write

**Priority** P2 · **Severity** Medium · **Class** Architecture / Security · **Confidence** VERIFIED · **Complexity** Medium · **Session** S12 — Testing and continuous integration · **Status** Queued · no change seen on main

**Files:** `tests/access-registry-coverage.test.ts:62-66, 144-191`; census of `app/api` (199 of 833 mutating route files have no assertion call in the file).
**Description:** the registry coverage test proves each route is declared and that its source contains, somewhere, a text match for a session guard and a permission guard (a regular expression over the file text, with `domain-helper` entries exempt from the permission match). It does not check that the guard runs before the first write, that the call is not in dead code, or that the domain function a thin route delegates to actually asserts. For 199 mutating routes (24%) the route file holds no permission call at all (examples: all of `automated-payroll/runs/*`, `direct-orders/[id]/*`, `marketing-requests/[id]/*`, `production-planning/*`, `weekly-plans/[id]/*`, `vacations/requests/[id]/*`), so correctness rests on the service function.
**Evidence:** hand check of 14 such routes found the assertion in the service every time (list in section 3.2); the other ~185 were not opened.
**Business impact:** a future route or service edit that drops an assertion in a delegating module passes CI and ships to production within minutes, with money-moving routes (payroll runs, deductions, direct orders) among the delegating ones.
**Recommended fix:** a second contract test that, for every `domain-helper` registry entry, resolves the called service function and requires an assertion in its first statements (or an explicit `@guard` annotation checked by the test), plus a break-the-fix check.
**Possible side effects:** annotating ~200 service functions.
**Complexity:** Medium. **Acceptance:** removing the assertion from any one delegated service fails CI. **Regression tests needed:** the new contract test and a planted-breach case.
- **19 November 2026 — every delegating route traced.** The continuation followed all 352 mutating route files with no permission call in the file to their first write (the count is wider than 199 because it counts only explicit permission calls): 242 check a permission or role first, 24 limit the write to the caller's own record, 82 verify a secret or token first, 4 check something other than what the registry declares, and none is unguarded or checks after the write (`PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`, section 6). That closes the coverage gap for today's code, not the finding: nothing yet fails CI when a delegated check is removed, so the status and the fix are unchanged. The census found F-CRM-016 and F-PLT-013.

#### F-PLT-003 — The service-role client is used at 2,671 call sites, so row-level security is not the working boundary

**Priority** P2 · **Severity** Medium · **Class** Architecture / Security · **Confidence** VERIFIED · **Complexity** High · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

**Files:** `src/lib/supabase/server.ts:308-335`; Grep counts (section PLT-12).
**Description:** the service-role client (bypasses row-level security) is obtained at 2,671 call sites across `src` and `app`, including 36 inside route handlers themselves; the user-scoped or RLS-cookie clients appear at 7 sites. Visibility is therefore application-scoped, as `AGENTS.md` §8 states. This audit records the scale: every one of those sites is an authorization boundary with no database-level backstop.
**Evidence:** counts by folder; `getSupabaseRlsClient` is defined (`rls-server.ts`) but used almost nowhere.
**Business impact:** any unguarded read or mutation, anywhere, exposes payroll, salary and personal data; combined with F-PLT-002 a single missed assertion has no second line.
**Recommended fix:** do not attempt to migrate 2,671 sites. Add a thin defence for the highest-risk tables (salaries, payslips, documents, sessions): restrictive RLS that service-role-only writes satisfy, plus an inventory test listing which route may touch which sensitive table. Treat this as a decision for the owner, not a defect to chase.
**Possible side effects:** RLS changes interact with the Supabase bridge sessions.
**Complexity:** High. **Acceptance:** documented table-by-table boundary and a test pinning it. **Regression tests needed:** access-boundary tests per sensitive table.

#### F-PLT-004 — On a cold start with the override table unreadable, the compiled defaults silently re-grant revoked permissions

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Fixed (#327) · re-checked 19 Nov

**Files:** `src/lib/auth/permissions.ts:2246-2272`, `:2157`.
**Description:** when the override table cannot be read, the code keeps the last-known matrix, but on a cold start with no prior matrix it falls back to the compiled defaults, which silently re-grant anything an administrator revoked through an override. The cache is per process (30 seconds, `clearPermissionMatrixCache` only clears the local copy), so an override change takes up to 30 seconds to reach every instance if more than one runs.
**Business impact:** a database blip during a deploy could briefly widen access to the default level; a revoke is not instantaneous on a second instance.
**Recommended fix:** on a cold-start load failure, answer 503 for permission-dependent requests (as the session layer does) instead of serving defaults, or persist the last matrix to disk; document the 30 s window.
**Complexity:** Low. **Acceptance:** a simulated failed first load never grants beyond the last stored matrix. **Regression tests needed:** cold-start failure test.

#### F-PLT-005 — Two scheduled routes neither ping the dead-man's switch nor record a heartbeat

**Priority** P3 · **Severity** Low · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S04 — Notification and communication reliability · **Status** Its recommendation worked on (REC-049 #359) · not re-checked

**Files:** `app/api/cron/attendance-weekly-digest/route.ts`, `app/api/cron/marketing-assignment-backfill/route.ts` (no heartbeat or dead-man ping in the route or the job-schedule list); `src/lib/cron-control/job-registry.ts:1-60` (6 entries, header says "9 live cron routes"); `app/(admin)/admin/cron-control/page.tsx:25-27`.
**Description:** of 50 cron routes, 2 neither ping the dead-man's-switch nor record a heartbeat (probation-milestones, code-backup-verify and marketing-pharmacy-code-sync use other documented paths), so a stopped run of those two goes unseen; the manifest comment states 9 routes while the file lists 6 and 54 cron-secret routes exist (the registry test covers all of them, the manifest does not).
**Business impact:** a silently paused weekly attendance digest or assignment backfill is not alarmed.
**Recommended fix:** add both to `JOB_SCHEDULES` with a grace period and wrap them like their siblings; correct the stale comment.
**Complexity:** Low. **Acceptance:** both appear in the heartbeat sweep. **Regression tests needed:** the existing job-schedule/doc table parity test.

#### F-PLT-006 — Spreadsheet uploads pass on extension or declared type, with no check of the file's bytes

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** LIKELY · **Complexity** Low · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

**Files:** `src/lib/uploads/spreadsheets.ts:85-120`; `app/api/recruitment/candidates/import/route.ts:20-28`; `app/api/marketing-requests/bulk-upload/route.ts:56-80`.
**Description:** (a) spreadsheet type validation passes when the extension OR the MIME type is allowed (`extensionAllowed || mimeAllowed`), with no signature check of the file bytes; (b) 25 of 76 `formData()` routes show no size or type token in the route file (many delegate to a service, only 12 were opened); (c) `marketing-requests/bulk-upload` parses the uploaded workbook before the Super Admin check, which lives inside the service, so any signed-in user can make the server parse a file of up to the proxy ceiling (10 MB) before being refused.
**Confirm by:** reading the 13 remaining unlabelled routes' services for a size check.
**Business impact:** modest resource abuse by a signed-in user; no data exposure found.
**Recommended fix:** check the role before parsing, require extension AND MIME, and check the zip signature for `.xlsx`.
**Complexity:** Low. **Regression tests needed:** upload validation unit tests.

#### F-PLT-007 — Share-link passcodes from before the scrypt format still verify with an unsalted SHA-256

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked

**Files:** `src/lib/share-links/passcode-hash.ts:31-33, 55-59`.
**Description:** share-link passcodes created before the scrypt format still verify with an unsalted-by-row SHA-256 of `token:passcode`. New links use scrypt with a random salt.
**Business impact:** an old link whose database row leaks lets the passcode be brute-forced offline quickly.
**Recommended fix:** re-hash on first successful use, then retire the legacy branch.
**Complexity:** Low. **Acceptance:** after the migration no `passcode_hash` lacks the scrypt prefix.

#### F-PLT-008 — The WhatsApp sign-up route is unauthenticated and relies on the one-time code alone

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** LIKELY · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Worked on (#345) · not re-checked

**Files:** `app/api/whatsapp/embedded-signup/exchange/route.ts:36-90`.
**Description:** an unauthenticated POST takes a one-time code and a `wabaId` and, using the server's app secret, exchanges the code and subscribes this application to that account's webhooks. The route documents why (the code is only valid for this app and issued to app role holders; the side effect is idempotent). Protection is a per-address limit of 10 a minute with an in-memory fallback.
**Confirm by:** checking that an attacker with any valid code cannot make the app subscribe to an unrelated account (Meta-side behaviour).
**Business impact:** low; the worst case is a webhook subscription to an account the caller controls.
**Recommended fix:** require a signed-in system administrator, or bind the request to a server-minted state parameter.
**Complexity:** Low.

#### F-PLT-009 — The only password rule on the application side is eight characters

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-058 #327) · not re-checked

**Files:** `src/lib/auth/change-password.ts:93`, `src/lib/auth/password-setup.ts:832`.
**Description:** the only password rule is 8 or more characters (no breach or common-password check on the Phoenix side; production GoTrue refuses leaked ones and the code then replaces the password there, per `platform.md`). Mitigations present: bcrypt hashing, per-account and per-address throttling, lockout, blocklist.
**Recommended fix:** a local common-password list and a length of 10 for privileged roles; owner decision.
**Complexity:** Low.

#### F-PLT-010 — Three pieces of inert code in the security path, including a permission granted to nobody

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

**Files:** `proxy.ts:55-107` (preview read-only wall, builder preview login exemption; inert unless `APP_ENV=preview` and `PHOENIX_PREVIEW_READ_ONLY=true`, which the code itself calls unused on Railway); `app/employee-portals/account-activation/page.tsx:21-25` and resource `account_activation` (granted to no role; the only role that held it is retired); `src/lib/cron-control/job-registry.ts`.
**Description:** three pieces of inert or dead code in the security path. The retired seat itself stays by locked rule; its now-unreachable page and resource are separate.
**Recommended fix:** delete the preview wall and the dead page in a cleanup PR with their tests; keep the retired role key.
**Complexity:** Low.

#### F-PLT-011 — The content security policy allows inline styles and images from any https source

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** VERIFIED · **Complexity** Medium · **Session** S01 — Security and authorization hardening · **Status** Worked on (#342) · not re-checked

**Files:** `src/lib/security/content-security-policy.ts` (`style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob: https:`).
**Description:** scripts are nonce plus `strict-dynamic`, which is strong; styles allow inline and images allow any https source, which permits injected-markup exfiltration through image URLs if an HTML injection ever occurs.
**Recommended fix:** none urgent; consider a style nonce and an image allow-list once the inline styles are measured.
**Complexity:** Medium.

#### F-PLT-012 — The beacon and fallback rate limiters count per instance and reset at every deploy

**Priority** P3 · **Severity** Low · **Class** Reliability · **Confidence** VERIFIED · **Complexity** — · **Session** S04 — Notification and communication reliability · **Status** Worked on (#355) · not re-checked

**Files:** `app/api/telemetry/page-timing/route.ts:30-47`, `src/lib/security/api-rate-limit.ts:12-14, 87-95`.
**Description:** the beacon and the optional memory-fallback limiter keep their counters in process memory, so limits are per instance and reset at every deploy; bounded maps prevent unbounded growth (audit 2026-10-26 points 21-23 are fixed).
**Business impact:** negligible for the beacon; for the fallback it only matters where a route opted into `onStoreError: "memory"` (two routes).
**Recommended fix:** none needed; record as known.

#### F-PLT-013 — The access registry is not applied at run time and disagrees with the code in both directions

**Priority** P3 · **Severity** Low · **Class** Security / Documentation · **Confidence** VERIFIED · **Complexity** Low · **Session** S12 — Testing and continuous integration · **Status** New finding · found 19 Nov · **Found** 19 November 2026 (continuation, section 6)

**Files:** `src/lib/security/access-registry.ts` (entries at 891, 900, 958, 964, 1354, 1470, 1491, 1521, 1538, 2597-2598, 2751); `app/api/exports/table/route.ts:70-90`; `app/api/errors/client/route.ts:34-92`; `app/api/direct-orders/report/export/route.ts:25-30`; `app/api/admin/question-prompts/route.ts:86`; `app/api/sales/weekly/normalizer/mappings/template/route.ts:30`.
**Description:** the registry is read by contract tests only.
- **Where the routes allow more than the registry says:** `exports/table` (sign-in against `overview:read`); `errors/client` (guests, by design); `direct-orders/report/export` (read against export; harmless today); the screening-question routes (`admin:update` also accepted); the weekly mapping template (a CEO bypass); and the Early Birds decision (F-CRM-016).
- **Where the code is safer than the registry says:** vacations, automated payroll, eleven marketing-request routes under a catch-all, contact lists, vacation-day requests and area consolidation.

A reader cannot tell from the registry what a route requires.
**Fix:** drive REC-080's refusal harness from the registry, so a route that allows more than its entry fails; correct the entries listed.
**Answered by:** REC-080.

#### F-PLT-014 — Full page loads of the portal miss the usual first-byte and page-ready lines for more than half of loads; one in ten waits 8 to 11 seconds

**Priority** P2 · **Severity** Medium · **Class** Performance · **Confidence** VERIFIED · **Complexity** Medium · **Session** S10 — Performance optimization · **Status** New finding · found 19 Nov · **Found** 19 November 2026 (continuation, section 15)

**Files:** production's `page_timings` table (read with SELECT, 5 to 19 November 2026); `src/lib/observability/page-timing-intake.ts`; `supabase/migrations/20261101233000_page_timings.sql`.
**Description:** over 14 days of real use, a full load of the portal misses the usual lines for a good page at the median.
- **First byte:** 1.7 seconds on larger devices and 2.0 on phones, against 0.8; 5.1 and 5.5 at the 90th percentile.
- **Looks ready:** 3.1 and 3.3 seconds, against 2.5; 7.6 and 8.8 at the 90th percentile. The portal overview reaches 7.0 and 10.7 seconds at the 90th percentile, and direct orders 12.8 seconds to look ready.
- **Taps inside the app** take 0.12 to 0.32 seconds at the median on every busy page, so the slowness is in full loads only.

The first byte is half of the page-ready time at the median and two-thirds at the 90th percentile, and phones are barely slower than larger devices. So the cost is the server's work for each page: the full-table reads of F-DB-003 and the overview's poor overlap (continuation, section 14.4). The record does not split the server's time, so which read costs most is not measured.
**Fix:** time the server's work, read by read, for the five busiest portal pages (Field CRM visits, the portal overview, Field CRM list, plan and team); cut the full-table reads behind them (REC-042); stream the slow parts; set a budget per page — a median first byte under 0.8 seconds and a page ready under 2.5 seconds — read from the same record.
**Answered by:** REC-045.

#### F-PLT-015 — The page-time record keeps only portal and admin pages, so 173 of 533 pages, 106 of them office pages, are never timed

**Priority** P3 · **Severity** Low · **Class** Observability · **Confidence** VERIFIED · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** New finding · found 19 Nov · **Found** 19 November 2026 (continuation, section 15)

**Files:** `src/lib/observability/page-timing-intake.ts:24`; `supabase/migrations/20261101233000_page_timings.sql:31`.
**Description:** the record keeps a page only when its address starts with `/employee-portals` or `/admin` and has at most four parts; the table's own check refuses anything else. Of the 533 pages in the build on `main` at `9b51c4666`, 173 are never timed. 106 of them are office pages: sales 34, the workspace 20, recruitment 18, attendance 11, coaching 9, leave 5, customer 360 5 and probation 4. Seven deeper portal and admin pages are also left out. A section whose name holds a digit is filed as an id, so the employee 360 pages are recorded as `/employee-portals/:id`. The office staff's own pages cannot be measured or given a budget.
**Fix:** widen the pattern, and the table's check in the same migration, to every signed-in page; allow one more level; recognise an id by its shape, not by any digit. Keep the no-names rule.
**Answered by:** REC-045.

### Navigation, shell and action hubs — `modules/navigation-shell.md`

#### F-NAV-001 — The portal has two hand-maintained navigation lists that have drifted

**Priority** P1 · **Severity** High · **Class** Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S08 — Navigation restructuring · **Status** Still holds · re-checked 19 Nov

- Severity High, class Architecture, confidence VERIFIED.
- Files: `src/components/employee-portal/employee-portal-layout.tsx:339-759`; `src/config/system-navigation.ts:1706-2284`; `src/lib/employee-portal/navigation.ts`; `tests/employee-portal-nav-catalog-sync.test.ts`.
- Description: the sidebar a person sees (16 sections, 91 items) is built in the layout; the catalog (11 sections, 87 items) feeds the command palette, tab titles and module locks. Eighteen sidebar destinations are missing from the catalog, and 12 catalog hrefs are not in the sidebar.
- Evidence: scripted comparison (`portal.mjs`); `navigation.ts` itself says a catalog entry does not put a link in the portal; the sync test records the gaps in `portalCatalogRecordedRoutes` rather than closing them.
- Root cause: two sources of truth grew separately and the test ratchets the drift instead of removing it.
- Impact: a new portal page gets a sidebar link but no tab title or lock mapping; a catalog entry can promise a page no one can reach.
- Fix: generate the sidebar from the catalog (flags attached to catalog rows), or generate the catalog from the layout.
- Side effects: tab titles and module locks change for the 18 pages; needs an owner pass on which of the 12 catalog-only rows to delete.
- Complexity: L.
- Acceptance: one list; sync test asserts equality with an empty allowance list.
- Regression tests: extend `employee-portal-nav-catalog-sync.test.ts` to fail on any difference.

#### F-NAV-002 — The Super Admin rail is 235 rows in 58 sections while the governing document says 47

**Priority** P2 · **Severity** Medium · **Class** UX · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Medium, class UX, confidence VERIFIED.
- Files: `system-navigation.ts:5838-5904` (`promoteHubRows`); `docs/navigation-restructure.md`.
- Description: since the 2026-09-05 promotion every hub card is a rail row. Mitigations exist (12 domains, search, Cmd+K, favourites), but the document still describes a 47-row rail.
- Evidence: per-role dump, Super Admin 58/235/280.
- Root cause: ruling 10 (Layer 1 is Approvals plus Organogram only) pre-dates the later promotion ruling; the doc was never updated.
- Impact: new staff cannot learn the layout from the doc; the rail is long for the one role that sees it all.
- Fix: update the doc to the measured structure; add a test that fails when the doc's stated count is wrong, or drop the count from the doc.
- Side effects: none.
- Complexity: S.
- Acceptance: the doc states current counts and how they are verified.
- Regression tests: a doc-sync assertion in `tests/nav-hub-promotion.test.ts`.

#### F-NAV-003 — The sidebar logo and the landing page disagree for several seats

**Priority** P2 · **Severity** Medium · **Class** Functional · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Medium, class Defect, confidence VERIFIED.
- Files: `src/components/layout/sidebar.tsx` (`SidebarBrand`, about 1513-1560); `src/lib/auth/landing.ts`.
- Description: in admin mode the logo goes to `/admin/access`, with only CEO and SFE Manager special-cased in `commandCenterHomeRoles`. Finance Manager and Financial Advisor lack `admin_access:read`, so the logo leads to a refusal. In HR mode the logo goes to `/hr/workspace` while landing is `/hr/admin/hr-command-center`.
- Evidence: `aa.mjs` output of permission and landing per role; read of the logo code.
- Root cause: two separate home maps.
- Impact: the first thing a Finance Manager clicks after landing sends them to an error card.
- Fix: have the logo read `resolveLandingPathForRole`.
- Side effects: HR seats' logo changes target.
- Complexity: S.
- Acceptance: for every role the logo href equals its landing path.
- Regression tests: a role-sweep unit test comparing both functions.
- **19 November 2026 — the same cause reaches refusals, seen live.** In the production role sweep
  (continuation, section 14.3) a refused page sent each office seat to one of five places, each written
  into the page: `/admin`, `/employee-portals` (`app/(admin)/admin/workflow-control/page.tsx:16`,
  `email-templates/page.tsx:18`, `finance-command-center/page.tsx:20`), `/admin/admin-tools`
  (`view-as-seat/page.tsx:18`), `/admin/access`, or the seat's landing page. A CEO or Finance Manager refused
  Workflow Control or Email Templates is first sent to the employee portal, the wrong shell. Nothing opens
  that should not. The fix widens to: every refusal and the logo read `resolveLandingPathForRole`.

#### F-NAV-004 — Monthly Closing is "alone" for some roles and inside a band for others

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Medium, class Inconsistency, confidence VERIFIED.
- Files: `system-navigation.ts:1399` (`sales-source-of-sales`), `:1540` (`monthly-closing`); `active-path.ts` `dedupeSectionsByHref`; `tests/navigation-ruling-11-analytics.test.ts:127-148`.
- Description: ruling 1 says Monthly Closing stands alone. For Super Admin and SFE Manager `dedupeSectionsByHref` keeps `/sales/monthly-closing` in the 5-row "Closing & Achievement" band, so the standalone section is dropped. CEO sees it alone. Finance Manager sees a "Monthly Closing" row pointing to `/admin/analytics/monthly-closing/details`, a different page.
- Evidence: `mc.mjs` output. The test skips a role when the section is absent (`if (!resolved) continue`), so the dropped section is not caught.
- Root cause: first-wins dedupe plus a test that cannot see a missing section.
- Impact: ruling 1 is not met for the two roles that use Monthly Closing most; this report does not propose reversing the ruling.
- Fix: decide which surface carries the single row for those roles and make the test assert presence per role.
- Side effects: band loses one row for Super Admin.
- Complexity: S.
- Acceptance: for each role that can see `/sales/monthly-closing`, a one-row Monthly Closing section exists.
- Regression tests: invert the `continue` into an assertion for the roles that hold the permission.

#### F-NAV-005 — About 19 destinations are listed more than once

**Priority** P2 · **Severity** Medium · **Class** UX · **Confidence** VERIFIED · **Complexity** Medium · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Medium, class Duplication, confidence VERIFIED.
- Files: `system-navigation.ts` (script `dups.mjs`).
- Description: examples are `/admin/weekly-plans/calendar`, `/recruitment/mr-hiring` (two rail sections), `/admin/pm-products`, `/workspace/*` requests, `/admin/approvals/vacation` and `/admin/approvals/excuse` (Leave Approvals and Vacation Approvals), `/resignations`, `/admin/payslips-center`, `/admin/field-workforce-compliance`, `/admin/vacation-report`, `/admin/company-activity-report`, `/admin/direct-orders`, `/sales/monthly-closing`, `/admin/report-it/new`, `/admin/notification-confidence`, `/leave-management/vacation-report`. The HR rail repeats within itself (`/hr/business-cards` x3, interview calendar x3, hiring-documents, hiring-pack and payslips-center x2).
- Evidence: `dups.json`.
- Root cause: hub promotion adds rows without removing the hand-authored rows that already pointed at the same page.
- Impact: longer rails; `dedupeSectionsByHref` hides some copies silently depending on role, making the rail differ per role for no stated reason.
- Fix: one owner row per destination; make a repeat an explicit alias list in the config.
- Side effects: some bands shrink.
- Complexity: M.
- Acceptance: a test lists allowed repeats; any other repeat fails.
- Regression tests: new unique-href test over all rails.

#### F-NAV-006 — The same label points at different pages, and the same page carries different labels

**Priority** P2 · **Severity** Medium · **Class** UX · **Confidence** VERIFIED · **Complexity** Medium · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Medium, class Inconsistency, confidence VERIFIED.
- Files: `system-navigation.ts`.
- Description: "Leave Management" (`/admin/finance-leave-management` vs `/leave-management`); "Fingerprint Report" (`/workspace/fingerprint-report` vs `/attendance/fingerprint-report`, in admin and HR); "Monthly Closing" (`/sales/monthly-closing` vs `/admin/analytics/monthly-closing/details`). Different labels for one page: Planning Calendar / Company Planning Calendar; D.Orders Approvals / Direct Orders; Deduction Disputes / Deductions; Daily Forecast / Phoenix CRM (`/admin/field-crm`); `/admin/outstation/expense-command` has three labels.
- Evidence: `dups.json`.
- Root cause: labels typed per row with no shared name registry.
- Impact: search and Cmd+K return near-identical results with different destinations.
- Fix: one label per destination from a registry; disambiguate the three same-label pairs.
- Side effects: labels staff are used to change.
- Complexity: M.
- Acceptance: no label maps to two destinations in one role's rail.
- Regression tests: label-uniqueness per role.

#### F-NAV-007 — "Approvals Hub" names three different things, and the folder names are inverted

**Priority** P2 · **Severity** Medium · **Class** UX / Code quality · **Confidence** VERIFIED · **Complexity** Medium · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Medium, class Naming, confidence VERIFIED.
- Files: `src/lib/action-center/`, `src/lib/approvals-hub/`, `app/(admin)/admin/approvals-hub/page.tsx`.
- Description: "Approvals Hub" is a rail section, a domain and a page; the page at `/admin/approvals-hub` is the residual inbox labelled "Other Approvals". The code folder `action-center` backs that page and `approvals-hub` backs the dedicated inboxes.
- Evidence: page and library reads.
- Root cause: successive migrations moved content without renaming.
- Impact: new developers edit the wrong folder; the page title and rail label disagree.
- Fix: rename the page route or retitle it; leave folder renames to a later move.
- Side effects: bookmarks (keep redirects).
- Complexity: M.
- Acceptance: one name per surface in UI and docs.
- Regression tests: none needed beyond redirect test.

#### F-NAV-008 — Ten portal pages are orphaned mirrors of admin tools

**Priority** P2 · **Severity** Medium · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Medium, class Dead code, confidence VERIFIED.
- Files: the ten listed in section C; `tests/recruitment-hub-portal-coverage.test.ts` (`ORPHANED_PORTAL_MIRRORS`).
- Description: pages with no navigation entry and no in-page link, left after the Talent Acquisition portal role was retired. Only seven are on the test list.
- Evidence: `classify.json` orphan list; code comments.
- Root cause: role retirement removed the links but not the pages.
- Impact: live routes with their own permission surface that nobody maintains.
- Fix: redirect each to its admin twin, then delete after a retention window; add the other three to the list meanwhile.
- Side effects: external bookmarks.
- Complexity: S.
- Acceptance: the orphan list equals the set of orphaned pages computed by script.
- Regression tests: a script-backed route-orphan test.

#### F-NAV-009 — Admin and portal section ids collide

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** LIKELY · **Complexity** Medium · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Medium, class Data integrity, confidence LIKELY.
- Files: `system-navigation.ts` (admin and portal arrays); `/admin/sidebar-layout`.
- Description: `approvals-hub`, `leave-management`, `payroll` and `pharmacovigilance` exist as ids in both arrays. Saved layouts are keyed by section id.
- Evidence: id comparison script; the key is not namespaced in the layout code that was read.
- Root cause: ids are only unique per array.
- Impact: a personal layout saved in one mode could reorder or hide a section in the other.
- Fix: namespace saved keys by mode.
- Side effects: existing saved layouts need a migration or a reset.
- Complexity: M.
- Acceptance: ids unique across all arrays or keys prefixed.
- Regression tests: unique-id test across arrays.

#### F-NAV-010 — The portal's badge switch is hand-written and covers 7 of 11 keys

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Low, class Duplication, confidence VERIFIED.
- Files: `employee-portal-layout.tsx:~901-909` (`RowNavBadge`); `nav-badge.tsx`.
- Description: the shared `ApprovalNavBadge` handles 11 keys; the portal copy handles 7.
- Evidence: reading both. The shared file's own header comment documents this risk.
- Root cause: copy instead of reuse.
- Impact: a badge added to the shared map silently never shows in the portal.
- Fix: use `ApprovalNavBadge` in the portal.
- Side effects: extra requests if the batch endpoint is not shared.
- Complexity: S.
- Acceptance: one badge component.
- Regression tests: key-parity test.

#### F-NAV-011 — Deduction disputes are not a Needs You adapter

**Priority** P2 · **Severity** Medium · **Class** Integration · **Confidence** LIKELY · **Complexity** Low · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-031 #374) · not re-checked

- Severity Medium, class Gap, confidence LIKELY.
- Files: `src/lib/needs-you/sources.ts:1360`.
- Description: calendar disputes are an adapter; the Deduction Disputes queue (which has a rail badge) is not. Dispute Center and `/admin/vacation-day-work` should be checked too.
- Evidence: adapter list read; the badge exists in the rail.
- Root cause: adapters were added per request.
- Impact: the Super Admin board can show empty while money-affecting disputes wait.
- Fix: add an adapter on the same loader the badge uses.
- Side effects: board gets longer; respect the lane rule (do not widen lanes).
- Complexity: S.
- Acceptance: board count equals the badge count.
- Regression tests: parity test between badge keys and adapters.

#### F-NAV-012 — Workflow Control names a registry module that does not exist

**Priority** P3 · **Severity** Low · **Class** Architecture · **Confidence** LIKELY · **Complexity** Low · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-005 #360, REC-005 #356) · not re-checked

- Severity Low, class Data, confidence LIKELY.
- Files: `src/lib/workflow-control/definitions.ts` lines 372, 417, 458, 588.
- Description: `registryModuleKey: "employee_lifecycle"` matches no seeded module (real keys are resignations, probation, contracts, offers). The field is not consumed elsewhere.
- Evidence: grep; DB rows were not read.
- Root cause: a planned grouping key never created.
- Impact: harmless today; misleads anyone wiring the map to the registry.
- Fix: use the real keys or remove the field.
- Side effects: none.
- Complexity: S.
- Acceptance: every key resolves to a seeded module.
- Regression tests: key-exists test against the seed list.

#### F-NAV-013 — Workflow Control and the architecture doc cover only part of the workflow estate

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Medium · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-005 #360, REC-005 #356) · not re-checked

- Severity Medium, class Documentation gap, confidence VERIFIED.
- Files: `definitions.ts`; `docs/workflow-and-route-architecture.md`.
- Description: the map has 8 domains; direct orders (registry-governed), market awareness, excuses, weekly plans and disputes are absent. The doc omits direct orders and market awareness. Five transition tables live only in code (section E.2).
- Evidence: greps of both files.
- Root cause: map is hand-written and static.
- Impact: the "single place to see every workflow" is not that.
- Fix: add the missing domains, or label the page as partial.
- Side effects: none.
- Complexity: M.
- Acceptance: every registry module and every code table appears or is declared out of scope.
- Regression tests: coverage test against `workflow_registry_modules` seeds.

#### F-NAV-014 — The Needs You doc says 22 sources; the registry holds 26

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Low, class Documentation, confidence VERIFIED.
- Files: `docs/needs-you.md`; `sources.ts:1360`.
- Fix: update the text or remove the number. Complexity S. Acceptance: doc count matches `needsYouAdapters.length`.

#### F-NAV-015 — `docs/navigation-restructure.md` is stale

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Low, class Documentation, confidence VERIFIED.
- Description: written 2026-08-30; cites a 3,033-line config, 299 hrefs, a 47-row rail and "hr inert"; the config is now 5,904 lines, the HR shell is live, and the rail section is "Approvals Hub".
- Fix: add a dated status block; keep the eleven rulings untouched. Complexity S.

#### F-NAV-016 — Finance Manager is both allowed and excluded on two rows

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-057 #320) · not re-checked

- Severity Low, class Dead rule, confidence VERIFIED.
- Files: `system-navigation.ts` (Leave Approvals and Excuse Approvals rows).
- Description: Finance Manager is listed in `roles` and in `excludedRoles`; the exclusion wins, so the grant is dead.
- Fix: remove the dead grant. Complexity S. Test: no row lists a role in both.

#### F-NAV-017 — The domain layer's comments say eleven; there are twelve

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Low, class Documentation. File `sidebar-domains.ts` lines 29 and 65. Fix: change the text. Complexity S.

#### F-NAV-018 — A comment says the CEO lands on `/admin/sales-command`

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Low, class Documentation. File `permissions.ts` near line 2060; code lands on `/admin/ceo-command-center`. Fix: change the comment. Complexity S.

#### F-NAV-019 — Two empty `field-crm` layouts remain

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- Severity Low, class Dead code. Files: the two `field-crm/layout.tsx` files render only `RetiredTouchTrailCleanup`, scheduled for deletion. Fix: delete after the cleanup window. Complexity S.

#### F-NAV-020 — Only the portal has breadcrumbs

**Priority** P2 · **Severity** Medium · **Class** UX · **Confidence** VERIFIED · **Complexity** Medium · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Medium, class UX, confidence VERIFIED.
- Description: admin pages show an eyebrow in the page hero as text; `BackToPreviousPage` is used by two CRM components only. With 235 rows and deep hub bands, an admin page does not say where it sits.
- Fix: derive a breadcrumb from the section and domain in the page hero. Complexity M. Acceptance: every admin page in the rail shows domain, section and page. Test: render test over the hero.

#### F-NAV-021 — The HR rail repeats rows within itself

**Priority** P3 · **Severity** Low · **Class** UX · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Low, class Duplication. `/hr/business-cards` x3, interview calendar x3, three others x2 (see F-NAV-005). Fix: as F-NAV-005. Complexity S.

#### F-NAV-022 — Twenty-four pages are reachable only through an in-page link

**Priority** P3 · **Severity** Low · **Class** UX · **Confidence** VERIFIED · **Complexity** Low · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

- Severity Low, class Findability, confidence VERIFIED.
- Description: includes `/admin/field-sales/*` (four pages, from `ceo-command-center.tsx`), `/admin/profile` (topbar), `/admin/field-crm/team-visits`, `district-manager-plans`, `weekly-sheet`, `/employee-portals/approvals/early-bird`, `/marketing-requests`, `/recruitment/previous`, the portal contact-review and contracts pages. Most are intentional drill-downs; none is findable by search or Cmd+K.
- Fix: add palette-only entries for the ones a role needs by name. Complexity S.

### People and HR — `modules/people-hr.md`

#### F-HR-001 — The employee master keeps no change history beyond salary

**Priority** P1 · **Severity** High · **Class** Database / Reliability · **Confidence** VERIFIED · **Complexity** Medium · **Session** S03 — Database integrity and recovery · **Status** Fixed (#309, #367) · re-checked 19 Nov

- **Severity:** High · **Class:** Database · **Confidence:** VERIFIED
- **Files:** `src/lib/employees/employee-directory.ts:2965-2983, 3022-3028`; `supabase/migrations/20260924175023_employee_salary_change_log.sql:129`; trigger list on `employees` in `20260711135352_phoenix_production_schema_baseline.sql:31612-31700`.
- **Description:** an employee save is one upsert (`employees?on_conflict=hr_id`, merge-duplicates). The only audit is the salary-change trigger fed by two request headers. No trigger or code writes a general before/after for manager, title, line, area, status, hire date, payroll flag, bank or CRM fields. `src/lib/employees/` calls neither `writeAuditLog` nor `writeRequiredAuditLog`.
- **Evidence:** the module note on hire-date history says earlier values survive only as reminder metadata; trigger names listed are vacancy, lifecycle flags, immutability and reactivation guards, none an audit.
- **Root cause:** audit was added per risk (salary) rather than for the record.
- **Impact:** payroll and organogram disputes ("who moved her manager, when, who changed the hire date") cannot be answered; the hire date drives probation, leave and payroll.
- **Fix:** a generic AFTER UPDATE trigger writing changed columns (old/new, actor from the existing headers) into an `employee_change_log`, with a Super Admin history tab; exclude sensitive values by naming the column only.
- **Side effects:** write volume on bulk imports; must not log bank numbers in clear.
- **Complexity:** Medium. **Acceptance:** every changed column on a save yields one row with actor and time; salary rows remain.
- **Regression tests:** edit manager and hire date, assert two rows; import does not flood.

#### F-HR-002 — Hire and edit are chains of independent writes with no compensation

**Priority** P1 · **Severity** High · **Class** Reliability · **Confidence** VERIFIED · **Complexity** High · **Session** S05 — Workflow and hand-off fixes · **Status** Partly fixed (#360) · re-checked 19 Nov

- **Severity:** High · **Class:** Reliability · **Confidence:** VERIFIED
- **Files:** `src/lib/employees/employee-directory.ts:3022` (row), `:3032` (login name), `:3034` (compensation and residence, parallel), `:3044` (close vacancy), `:3061` (reassign manager ownership), `:3073` (pre-hire deductions); `app/api/employees/route.ts:226` (upsert), `:240` (link offer), `:249` (mark candidate hired), `:256` (provision login), `:269` (attach CV), `:293` (mailbox task, after response).
- **Description:** about ten sequential REST calls with no transaction, RPC or rollback. A failure after the row is written leaves a person with no compensation row, an unclosed vacancy or no login. The code comments call several steps "best effort" and say the route "never fails the save"; the module notes record three silent breaks in this chain ("new-hire-gets-no-organogram-seat…", "new-hire-account-is-empty-until-three-links-are-set").
- **Root cause:** the chain grew by adding follow-ups; the resignation side got a transactional RPC, the hire side did not.
- **Impact:** half-created hires that look "buggy and empty"; the fix is manual HR memory.
- **Fix:** move row + compensation + vacancy close + seat into one database function (as `phx_resign_employee_and_open_vacancy` does); keep login, CV and mail as retried, recorded follow-ups with a visible "hire incomplete" flag.
- **Side effects:** the triggers already seat the person; the function must preserve their order. **Complexity:** High.
- **Acceptance:** killing any step leaves either nothing or a recorded, retryable remainder. **Tests:** failure injection at each step.

#### F-HR-003 — "Complete a resignation" marks the record completed before the employee is changed

**Priority** P1 · **Severity** High · **Class** Database / Reliability · **Confidence** VERIFIED · **Complexity** Medium · **Session** S05 — Workflow and hand-off fixes · **Status** Partly fixed (#356) · re-checked 19 Nov

- **Severity:** High · **Class:** Reliability · **Confidence:** VERIFIED (retry behaviour LIKELY)
- **Files:** `src/lib/resignations/service.ts:2369` (restore RPC for cancel/reject), `:2373-2381` (row update with `updated_at` check), `:2400` (employee lifecycle), `:2406` (access), `:2415` (vacancy link), `:2431` (seat vacate).
- **Description:** the resignation row becomes `completed` first; four further writes follow, each able to throw ("a genuinely failing call throws", `:1279-1282`). A throw leaves a completed resignation with the employee still active, on payroll, in the seat. Re-running "complete" is probably refused by the workflow transition check (`assertResignationWorkflowTransition`), which would need to be confirmed. In the opposite order, cancel/reject runs the restore RPC (`:2369`) before the optimistic row update; if the row update then fails on a stale `updated_at` (`:2378`), the employee is already restored while the resignation still says approved.
- **Impact:** an employee paid and shown as working after the exit is "completed", or a restored employee with a live resignation. The Employees-page resign path does not have this problem (single RPC).
- **Fix:** one database function for the complete step (row + lifecycle + vacancy + seat), or run the side effects first and stamp the row last inside the same function; make the restore and the row update one unit.
- **Complexity:** Medium. **Acceptance:** failure at any step leaves the row unchanged. **Tests:** inject a failing seat vacate; assert status stays approved.

#### F-HR-004 — Nothing prevents two open resignations for one person

**Priority** P2 · **Severity** Medium · **Class** Database / Architecture · **Confidence** LIKELY · **Complexity** Low · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-028 #356) · not re-checked

- **Severity:** Medium · **Class:** Database · **Confidence:** LIKELY (confirm with a duplicate-count query)
- **Files:** `src/lib/resignations/service.ts:1594-1618, 1010-1040`; index list for `employee_resignations` (`20260711135352_phoenix_production_schema_baseline.sql:27196-27244`) shows only plain btree indexes.
- **Description:** `createResignationForEmployee` inserts without checking for an existing active row, and there is no partial unique index. The code itself says the Employees-page path inserts a second row for a person already in the Approvals Hub flow (`:2392-2395` comment).
- **Impact:** duplicate exit records, double vacancy intent, conflicting SLA reminders.
- **Fix:** partial unique index on `employee_hr_id` where status is not cancelled/rejected/completed, plus a guard message. **Complexity:** Low–Medium. **Tests:** second submit refused.

#### F-HR-005 — Probation runs on two data models joined by a best-effort mirror

**Priority** P2 · **Severity** Medium · **Class** Functional / Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-010 #372) · not re-checked

- **Severity:** Medium · **Class:** Architecture · **Confidence:** VERIFIED
- **Files:** `src/lib/probation/service.ts:1662-1774` (legacy decision, `employee_probation`/`probation_evaluations`, mirror at `:1736-1774`); `src/lib/probation/intelligence/decision.ts:172-238` (new `probation_cases` decision with `side_effects_applied_at` claim and rollback); `src/lib/probation/provisioning.ts:1-60`.
- **Description:** two decision doors both terminate or confirm a person. The new path claims side effects once and compensates; the legacy path applies side effects then mirrors, and a mirror failure is only logged to `probation_provisioning_failures`. The dashboard/CEO views read the new model; the tracker and notices read the legacy one.
- **Impact:** a decision recorded in one place can be missing in the other; two sets of reminders; every probation change must be made twice.
- **Fix:** retire the legacy evaluation decision after confirming no live row depends on it; until then a daily reconciliation that lists cases whose two models disagree.
- **Complexity:** High. **Tests:** decide via each door, assert both models.

#### F-HR-006 — Automatic probation exists only for Medical Representatives

**Priority** P2 · **Severity** Medium · **Class** Functional / Architecture · **Confidence** VERIFIED (19 Nov) · **Complexity** Medium · **Session** S05 — Workflow and hand-off fixes · **Status** Fixed (#369, owner decision) · re-checked 19 Nov

- **Severity:** Medium · **Class:** Functional · **Confidence:** VERIFIED on 19 November (UNVERIFIED at the audit, when it needed a business answer)
- **Files:** `src/lib/probation/intelligence/cases.ts:310` (`not_medical_representative`), `:225` comment (every manager/admin title excluded); mirror skip at `service.ts:1744`.
- **Description:** other hires (office staff, managers) get no case, no milestone emails and no decision step; only `employees.probation_end_date` and the lifecycle-risk tiles mention them. If office probation is a company policy, it depends on a person remembering.
- **Fix:** confirm policy; if required, a lightweight HR-only case with Day 75 reminder. **Complexity:** Medium.
- **19 November 2026 — Fixed, by owner decision (#369, REC-074).** Automatic probation now covers Medical Reps and District, Senior District, Regional and National Sales Managers; office roles never get a case, by the owner's rule. One list (`src/lib/probation/intelligence/cases.ts:233-239`) and the hire trigger hold the same rule, and a test fails if they differ. In production every field-role joiner of the last 90 days who is still employed has a case (59), and the 4 office joiners have none, as ruled. The owner question in the progress file (section 8, item 7) is answered.

#### F-HR-007 — Leave is read directly from its table by about forty files, each with its own status set

**Priority** P2 · **Severity** Medium · **Class** Code quality / Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Severity:** Medium · **Class:** Architecture · **Confidence:** VERIFIED
- **Files:** a code search for `v2_vacation_requests`/`vacationRequestsTable` in `src/lib` lists about 40 files, among them `attendance/fingerprint-report.ts:210` (approved, am/pm parts), `attendance/working-days.ts:263-279` (caller-supplied statuses), `deductions/connectors/vacation.ts:345-349` (approved, unpaid reasons), `private-calendar/service.ts:325-326` (adds pending and submitted for display), `phoenix-crm/server/team-calendar.ts`, `retention-risk/service.ts`, `probation/intelligence/hr-evidence.ts`, `field-workforce-compliance/recommendations.ts`.
- **Description:** `getApprovedLeaveDayMap` (`src/lib/vacation/approved-leave-days.ts`) exists as the intended door and 13 files use the day-map readers, but most others re-query. Different status and day-part filters are deliberate in places and accidental in others; nobody can list them.
- **Impact:** a new leave status or rule must be remembered in each reader; deductions, attendance and calendars can disagree about the same absence.
- **Fix:** a documented set of three readers (approved days, display days, pending) owned by the vacation module; route the others through them; a test that fails on a new direct reader. **Complexity:** High.

#### F-HR-008 — "Is this a working day?" is implemented in at least six places

**Priority** P2 · **Severity** Medium · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Severity:** Medium · **Class:** Code quality · **Confidence:** VERIFIED
- **Files:** `src/lib/field-workforce-compliance/weekend-policy.ts:19` (Friday, plus Saturday for non-reps), `src/lib/field-workforce-compliance/classifier.ts:64` and `ireports360-source.ts:105` (own `isFriday`), `src/lib/attendance/work-schedule.ts` (per-employee weekdays), `src/lib/vacation/service.ts:1096-1125` (per job-title weekly-off, Thursday/Saturday/Friday defaults), `src/lib/hr-calendar/calendar-logic.ts:23-26,172`, `src/lib/hr-ops-reports/periods.ts:32-44` (own `isFriday`), and Phoenix CRM's call-rate day.
- **Description:** Friday is hard-coded in at least four files; the weekly-off default is written twice (hr-calendar and vacation) with the same values; Saturday/Thursday handling differs by module on purpose (owner rules) but with no single table to read.
- **Impact:** the field absence calendar, compliance matrix, fingerprint judgement and HR calendar can disagree on a Saturday or Thursday.
- **Fix:** one `workingDayFor(person, date)` in a neutral module composed of the per-seat rules; the callers import it. **Complexity:** Medium–High.

#### F-HR-009 — HR-id normalisation is re-implemented in at least sixteen private copies

**Priority** P2 · **Severity** Medium · **Class** Code quality / Database / Reliability · **Confidence** VERIFIED · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Severity:** Medium · **Class:** Code quality · **Confidence:** VERIFIED
- **Files:** `function normalizeHrId` in `attendance/device-user-mapping.ts:133`, `attendance/fingerprint-report.ts:347`, `calendar/service.ts:56`, `employees/access-provisioning.ts:26`, `employees/employee-directory.ts:551`, `weekly-planning/*` (three), `payroll/allowance-policy.ts:34`, `marketing-requests/service.ts:1235`, `hiring-documents/service.ts:89`, `coaching/excel-export.ts:123`, `email/recipient-assurance.ts:74`, `auth/permissions.ts:2036`, `imports/employee-normalizers.ts:234`, `vacation/service.ts:431 (canonicalHrId)`, `attendance/metrics.ts:104`.
- **Description:** `src/lib/hr-id.ts` holds the canonical key and the legacy alias (`aaa` to `aa`); private copies do not apply the alias. The module notes record repeated incidents (`hr-id-normalization-fix-2026-07`, mixed-case filters matching nobody without an error).
- **Fix:** delete the private copies, import `canonicalHrIdKey`; add an ESLint/ratchet test against new ones. **Complexity:** Medium (many files, small edits).

#### F-HR-010 — Vacation approval writes the step before the request status check in the non-paid branch

**Priority** P2 · **Severity** Medium · **Class** Database / Reliability · **Confidence** LIKELY · **Complexity** Medium · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Worked on (#333) · not re-checked

- **Severity:** Medium · **Class:** Reliability · **Confidence:** LIKELY (concurrency; confirm by a double-click test)
- **Files:** `src/lib/vacation/service.ts:4636` (step decision), `:4643` (close sibling HR steps), `:4740` (request update `.eq("status", input.request.status)`), `:4688` (paid branch is a single RPC).
- **Description:** only the paid annual/emergency branch is atomic. For sick, compensatory, unpaid and first-six-months requests the approval step row is written, sibling steps closed, then the request is updated under a status compare. If the compare fails (a concurrent decision) the step stays decided and the request does not move.
- **Impact:** a stuck "decided step, pending request" until HR intervenes. **Fix:** route every approval through the same RPC or a step-and-request function. **Complexity:** Medium.

#### F-HR-011 — Retention themes are replaced by delete-then-insert after the main update

**Priority** P2 · **Severity** Medium · **Class** Database / Architecture / Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Worked on (#333) · not re-checked

- **Severity:** Medium · **Class:** Database · **Confidence:** VERIFIED
- **Files:** `src/lib/retention/service.ts:376-392` (`replaceThemes`), `:506-509` (update then replace), `:497-511`.
- **Description:** the conversation row is updated, then every theme row deleted, then re-inserted. A failure between delete and insert loses the confidential themes with no way back; the audit entry is written afterwards and records only that themes were replaced.
- **Fix:** one RPC that replaces themes atomically (or upsert by key and delete the rest). **Complexity:** Low.

#### F-HR-012 — One request runs about twenty-five unrelated daily jobs

**Priority** P2 · **Severity** Medium · **Class** Code quality / Architecture / Reliability · **Confidence** VERIFIED · **Complexity** Medium · **Session** S04 — Notification and communication reliability · **Status** Worked on (#359) · not re-checked

- **Severity:** Medium · **Class:** Reliability · **Confidence:** VERIFIED (production timing UNVERIFIED)
- **Files:** `app/api/notifications/daily/route.ts:165-320` (a single `Promise.all` of birthdays, contract renewals, holiday confirmation, vacation SLA, excuse SLA, resignation SLA, milestone notices, recruitment, marketing, outstation, pruning, needs-you), 488 lines.
- **Description:** each job is individually `.catch`ed, so one failure does not stop the others, but they share one request's time and database connections and all start at once; an infrastructure timeout loses every job's progress without a per-job record other than `onJobFailure`.
- **Fix:** register each HR job as its own cron entry with heartbeat (the platform already has `job-heartbeat-sweep`). **Complexity:** Medium.

#### F-HR-013 — Fingerprint-deduction decisions sit in the attendance module behind a role-name check

**Priority** P2 · **Severity** Medium · **Class** Functional / Code quality / Architecture · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-057 #320) · not re-checked

- **Severity:** Medium · **Class:** Architecture · **Confidence:** VERIFIED
- **Files:** `app/api/attendance/employee-day-report/decisions/route.ts` (`assertSuperAdmin`, `access.role !== "Super Admin"`), `.../all-summary/route.ts`; `src/lib/attendance/employee-day-report.ts` (`upsertAndDecideEmployeeDayDeduction`); 15 role-string comparisons in the cluster (`git grep 'role === "Super Admin"'`).
- **Description:** a money decision is made by writing `deductions_candidates` and `deductions_decisions` from the attendance domain, gated by the role name instead of `assertPermission("deductions", …)`. The owner rule that money is decided by the Super Admin is respected, but the check bypasses the permission matrix and the error is classified by string-prefix (`message.startsWith("Forbidden:")`).
- **Fix:** move the write behind a deductions-domain function and gate with the matrix. **Complexity:** Low–Medium.

#### F-HR-014 — Eleven error messages send the user to a schema file that does not exist

**Priority** P3 · **Severity** Low · **Class** Functional / Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** Queued · no change seen on main

- **Severity:** Low · **Class:** Code quality · **Confidence:** VERIFIED
- **Files:** `src/lib/hr-calendar/service.ts:20`, `app/(admin)/contracts/page.tsx:31`, `app/(admin)/employees/page.tsx:29`, `app/(admin)/organogram/page.tsx:27`, `app/(admin)/probation/page.tsx:35`, and six more (portal pages, vacancies report, employee import confirm). `supabase/phoenix-schema.sql` is absent.
- **Impact:** a deploy-before-migration message that cannot be followed. **Fix:** one shared "schema not ready, contact the administrator" helper. **Complexity:** Low.

#### F-HR-015 — The retention register's owning HR function is unassigned

**Priority** P3 · **Severity** Low · **Class** Functional / Code quality / Architecture · **Confidence** VERIFIED · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** Queued · no change seen on main

- **Severity:** Low · **Class:** Functional · **Confidence:** VERIFIED
- **Files:** `src/lib/auth/hr-functions.ts:731-733` (`engagement_retention` in `UNASSIGNED_HR_FUNCTIONS`); `src/lib/retention/service.ts:1-12` (comment still names HR Advisory, retired 2026-10-08).
- **Description:** only Super Admin writes and the CEO reads; the HR Business Partner described in the comment no longer exists, so the stay-discussion workflow depends on the HR Manager personally. Not a defect of code; a stale comment and an ownerless function.
- **Fix:** update the comment; the owner decides whether any seat takes it. **Complexity:** Low.

#### F-HR-016 — Very large files carry whole modules

**Priority** P3 · **Severity** Low · **Class** Code quality / Architecture · **Confidence** VERIFIED · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Severity:** Low · **Class:** Code quality · **Confidence:** VERIFIED
- **Files (lines):** `vacation/service.ts` 7,592; `employee-management.tsx` 4,787 (client, 25 `useState`, 15 `fetch`); `employee-directory.ts` 3,277 (78 functions); `employee-360-view.tsx` 2,921; `resignations/service.ts` 2,536; `vacation-report.tsx` 2,490; `deep-service.ts` 2,132; `digest-service.ts` 2,013; `vacation-request-form.tsx` 2,009; `milestones-workspace.tsx` 1,979; `probation/service.ts` 1,774; `hr/command-center.ts` 1,767; `org-chart.tsx` 1,652.
- **Impact:** review and test cost; merge conflicts (several comments say "files under concurrent edit"). **Fix:** split along the existing sections (directory reads vs writes; vacation request, approval, reports) when each is next touched. **Complexity:** Medium per file.

#### F-HR-017 — The same page is mounted three times and dead code is kept

**Priority** P2 · **Severity** Medium · **Class** Functional / Code quality / Architecture · **Confidence** VERIFIED · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Severity:** Medium · **Class:** Architecture · **Confidence:** VERIFIED
- **Files:** `app/(admin)/workspace/organogram/page.tsx:1-26` (retired redirect; says "THIRD copy of one report"); `src/components/workspace/admin-shell-employee-pages.tsx:769` (`WorkspaceOrganogramPage`, no caller; file is 948 lines); vacation request/report and probation exist under `(admin)/leave-management`, `(admin)/workspace/leave-management`, `app/employee-portals/*`.
- **Impact:** three shells to keep in step for permissions and layout; a "findability" test was satisfied by dead code (the file's own words).
- **Fix:** delete the unused export; decide whether the workspace shell copy of leave and probation is still reached. **Complexity:** Low.

#### F-HR-018 — Leave policy constants and one per-person exception are written into code

**Priority** P3 · **Severity** Low · **Class** Functional / Code quality / Performance · **Confidence** VERIFIED · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Severity:** Low · **Class:** Code quality · **Confidence:** VERIFIED
- **Files:** `src/lib/vacation/calculations.ts:21` (21 annual days), `:31` (`new Set(["a-7"])` calendar-year reset), `:36` (emergency cut-off hour 10), first-year and emergency constants nearby.
- **Description:** the single-employee leave exception is an owner instruction (2026-07-09), recorded in section 8; the point here is that a change needs a deployment and the person is named only by HR id.
- **Fix:** a small `leave_policy_exceptions` table read by the same function. **Complexity:** Low.

#### F-HR-019 — The leave closure checklist is stale

**Priority** P3 · **Severity** Low · **Class** Functional / Performance / Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** Queued · no change seen on main

- **Severity:** Low · **Class:** Functional · **Confidence:** VERIFIED
- **Files:** `docs/leave-module-closure-checklist.md:1-60` (branch `codex/leave-governance-compliance`, migration `20260531202329…`, every box unchecked, retention purge "dry-run only").
- **Impact:** a gate document nobody can use. **Fix:** replace with current checks or archive. **Complexity:** Low.

#### F-HR-020 — Whole-directory reads on single-record actions

**Priority** P3 · **Severity** Low · **Class** Performance / Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

- **Severity:** Low · **Class:** Performance · **Confidence:** VERIFIED (cost UNVERIFIED)
- **Files:** `src/lib/resignations/service.ts:1563, 1586` (directory read twice in one create), `:2268` (directory with inactive rows for one workflow action); `app/api/employees/route.ts:151, 303` (directory read again on every save to build the reply).
- **Fix:** a keyed lookup by HR id for scope checks; return the saved row instead of the directory. **Complexity:** Low–Medium.

#### F-HR-021 — The employee directory cache is per process

**Priority** P3 · **Severity** Low · **Class** Code quality / Reliability · **Confidence** VERIFIED (19 Nov) · **Complexity** Low · **Session** S04 — Notification and communication reliability · **Status** Fixed (#355) · re-checked 19 Nov

- **Severity:** Low · **Class:** Reliability · **Confidence:** VERIFIED on 19 November (UNVERIFIED at the audit, when it needed the number of production instances)
- **Files:** `src/lib/employees/employee-directory.ts:428, 537-539, 1441-1448`.
- **Description:** invalidation drops only the local copy; with more than one instance another keeps a copy for up to 90 seconds (30 s TTL plus 60 s stale window). Not an access control path (the auth gate reads status itself), but pages and scope filters can lag.
- **19 November 2026 — Fixed (#355, REC-083).** Each copy of the directory cache checks a shared change stamp every 10 seconds (`src/lib/employees/employee-directory.ts:554-578`), so another process now sees a change within about 10 seconds instead of up to 90. The 30-second limit still caps it. How many copies run no longer matters: a worker and a robot service run beside the website, and deploys overlap.

#### F-HR-022 — The punch feed depends on one machine and one shared token

**Priority** P2 · **Severity** Medium · **Class** Functional / Code quality / Reliability · **Confidence** VERIFIED (19 Nov) · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** Partly fixed (#317) · re-checked 19 Nov

- **Severity:** Medium · **Class:** Reliability · **Confidence:** VERIFIED on 19 November (UNVERIFIED at the audit, when it needed the deployment facts)
- **Files:** `local-attendance-agent/README.md`; `app/api/attendance/raw-punches/route.ts:250-292` (device-map rows written one at a time), `:365-392` (single `ATTENDANCE_AGENT_TOKEN`); `src/lib/attendance/ingestion-health.ts`.
- **Description:** a Windows service on a local PC reads the device; if that PC is off, punches stop arriving and attendance judgements for the field force and offices rely on punches downstream (digests, deductions). A health reader exists; whether it alarms an owner was not traced. The token is the only credential and "attendance feeds payroll" (README). The per-row device-map insert/update loops are an N+1 inside a bulk route.
- **Fix:** an alarm when the last punch is older than a working-day threshold; batch the map writes. **Complexity:** Low–Medium.
- **19 November 2026 — Partly fixed (#317, REC-085).** The stalled-feed alarm works and now also reaches Telegram (`src/lib/attendance/ingestion-health.ts:181-257`). The single machine and the single shared token stand. In the last 60 days the alarm fired on 21 days; the feed had 8 gaps over 48 hours, the longest 140 hours; 403 of 1,271 punches arrived more than 24 hours late. Severity stays Medium.

#### F-HR-023 — The Cairo-calendar-day helper is copied across modules

**Priority** P3 · **Severity** Low · **Class** Functional / Code quality / Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Severity:** Low · **Class:** Code quality · **Confidence:** VERIFIED
- **Files:** `src/lib/contracts/date-rules.ts:35-45` (comment: "duplicated here rather than shared because none of the three modules are exported for reuse"), `probation/date.ts`, `lifecycle-risk/metrics.ts`.
- **Fix:** one exported helper in `i18n/format`. **Complexity:** Low.

#### F-HR-024 — Passing probation sets payroll eligibility and organogram visibility unconditionally

**Priority** P3 · **Severity** Low · **Class** Functional / Security · **Confidence** LIKELY · **Complexity** Low · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-010 #372) · not re-checked

- **Severity:** Low · **Class:** Functional · **Confidence:** LIKELY
- **Files:** `src/lib/probation/service.ts:1669-1672`; `src/lib/probation/intelligence/decision.ts:202-203`.
- **Description:** both doors write `payroll_eligible: true` and `organogram_visible: true` on a pass, overriding a deliberate HR "off payroll" setting made during probation. (Also: `field-workforce-compliance/ireports360-source.ts` still describes a vendor mirror as its source; the file begins with a byte-order mark.)
- **Fix:** only set when the stored value is the probation default; record the change. **Complexity:** Low.

#### F-HR-025 — The employee edit route has no per-record scope check

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** LIKELY · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-057 #320) · not re-checked

- **Severity:** Low · **Class:** Security · **Confidence:** LIKELY
- **Files:** `app/api/employees/route.ts:99-103` (`employees:update` only); compare `[hrId]/photo/route.ts:48-55`, `[hrId]/cv/route.ts:146-152` (both add `canSeeEmployee`).
- **Description:** edit and create ride on the permission alone. Today `employees:update` is held by HR seats and the Super Admin who see everyone, so nothing leaks; the resignation service says in a comment that a narrow grant was masking the same gap (`resignations/service.ts:1581-1587`).
- **Fix:** add the same scope check before widening any grant. **Complexity:** Low.

### Recruitment and hiring documents — `modules/recruitment.md`

#### F-RCT-001 — Oversized core files

**Priority** P1 · **Severity** High · **Class** Code quality · **Confidence** VERIFIED · **Complexity** High · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Still holds · re-checked 19 Nov

Files: `src/lib/recruitment/interview-calendar.ts` (3,372 lines), `candidates.ts` (2,406), `hiring-pack/service.ts` (1,713),
`inbound/whatsapp-classify-session.ts` (1,554), `hiring-pack/hr-paper-text.ts` (1,324), `offers/service.ts` (1,297), `cv-extraction.ts` (1,290),
`hiring-pack/render-contract.ts` (1,193); components `recruitment-workspace.tsx` (6,457), `hiring-pack-manager.tsx` (3,223),
`paper-editor.tsx` (3,116), `offer-composer.tsx` (2,307), `screening-workstation.tsx` (1,762), `interview-calendar-view.tsx` (1,753),
`joining-form-page.tsx` (1,511). Description: the interview calendar domain file holds permissions, booking, hydration, redaction, CV upload,
sessions and week reads together. Evidence: line counts above; `interview-calendar.ts` mixes `hydrate` (941), `hydrateSessions` (1100),
CV upload validation (1713-1738) and the caller/role logic (407-440). Root cause: growth by addition; the module-memory pointer rules force
splits in the rules files but not in code. Impact: review and test cost, merge conflicts between parallel sessions. Fix: split
`interview-calendar.ts` into access, reads, writes, cv-upload; split `candidates.ts` into reads, writes, delete/merge. Side effects: import
paths; tests pin by path. Complexity: High. Acceptance: no file over about 1,500 lines in these folders with behaviour unchanged. Tests: existing
suites must pass untouched; add a size ratchet. Note: `recruitment-workspace.tsx` is the pool kept at `/recruitment/previous` until his Release 2
(section 8) and goes with it.

#### F-RCT-002 — A second Chromium launcher beside the shared one

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

Files: `src/lib/offers/pdf.ts:73-96` (`resolveChromiumPath`), `:140-150` (dynamic `puppeteer-core` load), `:197-205` (`puppeteer.launch` with its own args);
the shared copies are `src/lib/pdf/chromium.ts:154` (`resolveChromiumPath`), `:220` (`loadPuppeteer`), `:260` (`withChromiumPage`). The header of
`chromium.ts` says the plumbing is "One copy, for every document that needs one" and that a second copy is the failure it is placed to avoid; the
offer letter imports only the slot limiter (`offers/pdf.ts:8`) and keeps its own path search and launch. The other Chromium callers (job posts,
hiring-pack `paper-pdf.ts:49`, Spotlight `pdf.ts:94`, WhatsApp application `whatsapp-application-pdf.ts:37`) use the shared helper. Impact: the
next Alpine binary rename or flag change must be made twice; the offer letter is the one document nobody exercises daily, so it would break
quietly. Fix: make `renderOfferPdf` call `withChromiumPage` and keep its own `page.pdf()` options (the pattern `chromium.ts` documents).
Side effects: header/footer templates and `emulateMediaType` order must be preserved. Complexity: Low. Acceptance: one function resolves the binary;
offer PDF byte-for-byte layout unchanged in the existing render tests. Tests: an assertion that no file outside `pdf/chromium.ts` calls
`puppeteer.launch`.

#### F-RCT-003 — Zoom requests have no timeout

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-050 #356) · not re-checked

Files: `src/lib/zoom/meetings.ts:90` (token POST), `:147-152` (create meeting), `:188-201`, `:224`. No `AbortSignal`, no timeout anywhere in the file
(the only matches for "timeout" are none; Graph calls elsewhere use `AbortSignal.timeout`, e.g. `inbound/whatsapp-reply.ts:59`,
`whatsapp-embedded-signup exchange/route.ts:19-24`). Description: booking an interview with Zoom, or opening the calendar's Zoom insights,
awaits Zoom indefinitely. Impact: a hung Zoom call holds the booking request open and the HR user sees a spinner; the booking row has
`zoom_status`/`zoom_error` columns that suggest failures are meant to degrade, but a hang never reaches them. Fix: `AbortSignal.timeout(15000)` in
one wrapper. Side effects: a slow-but-successful create could now be recorded as failed; use the idempotent update path. Complexity: Low. Tests:
inject a never-resolving `fetchImpl` and expect `ZoomRequestError`.

#### F-RCT-004 — Interview calendar copy links never expire and the token lookup is not rate limited

**Priority** P2 · **Severity** Medium · **Class** Security · **Confidence** VERIFIED · **Complexity** Medium · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked

Files: `src/lib/recruitment/interview-calendar-links.ts:88-99` (insert has no expiry column), `:148-165` (`openInterviewCalendarLink` counts visits only),
`interview-calendar.ts:407-418` (`interviewCalendarCaller` loads the row by token on every API call), `app/share/interview-calendar/[token]/page.tsx:34-50`.
The token itself is strong (256 random bits, `interview-calendar-links.ts:47`). Contrast: the CV sheet link has a 90-day default and 365-day cap
(`cv-lifecycle-share-links.ts:48-49,122-129`), and the `.ics` feed is rate limited per address and per token (`ics/[token]/route.ts:31-32`). An
anonymous holder only views (candidate phone and email are redacted for guests, `interview-calendar.ts:1016-1040`), a signed-in holder gets the level
set on the link. Impact: a link posted once in a chat stays live until someone remembers to switch it off; no volume limit on guessing or scraping.
Fix: optional expiry (default 90 days, as for the CV sheet) and the same two rate-limit buckets as the `.ics` route. Possible side effect: a link he
meant to keep forever. Complexity: Medium (one migration column). Confidence that the "no expiry" is intended: see section 8.

#### F-RCT-005 — Candidate merge is a sequence of separate writes

**Priority** P2 · **Severity** Medium · **Class** Database · **Confidence** VERIFIED · **Complexity** High · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Worked on (#333) · not re-checked

File: `src/lib/recruitment/candidate-merge-service.ts:575-625` (step 2 deduped moves, step 3 `reassign` loop, step 4 append-only copies, step 5 relinks,
step 6 delete the duplicate, then the survivor update), with `moveDeduped` dropping a row when the survivor already has its own (`:419-432`,
reported in the summary text). No RPC, no transaction. Impact: a failure after step 3 leaves some children on the survivor and some on the
duplicate; a retry is possible because the duplicate still exists, but the half-state is visible meanwhile and "dropped" rows are gone for good. The
code's ordering note shows the author knew; delete has the same shape (`candidates.ts:2067-2088`, filings, shelves, record, storage, comments in
sequence, with the storage step explicitly non-fatal). Fix: one SQL function doing steps 2-6 in a transaction, TypeScript keeps the prediction and
the report. Complexity: High. Acceptance: forced failure at each step leaves both candidates unchanged. Tests: a failing-client fixture per step.

#### F-RCT-006 — Five separate document engines with no shared document base

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** LIKELY · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

Description: documents are produced by (a) shared Chromium helper (job posts `render.ts`, hiring papers `paper-pdf.ts`, Spotlight `pdf.ts`, WhatsApp
application sheet), (b) a private Chromium launcher (offers, F-RCT-002), (c) pdf-lib composition on a stored template (business cards
`render-pdf.ts:8-17,142`), (d) pdf-lib post-processing of Chromium output (page numbering and merging in `hiring-pack/paper-pdf.ts:136,249`, job posts
`render.ts:19`, application sheet), (e) a `.docx` writer for the bank letter (`bank-account-letter-docx.ts`), and Excel workbooks in `src/lib/export/`
(house table workbook and palette). `pdfmake` is a dependency, and `hiring-pack/render-shared.ts:6` and `offers/pdf.ts:19` record why it is not used
here, while other clusters use it (business review, double-visit report). The shared base is only Chromium location and a slot limiter; page
setup, fonts, asset inlining (`inlineLocalAssets`, `phoenix-pdf-assets.ts`) and print CSS are per document. Impact: font and asset fixes need
repeating; house identity applied per file. Not a defect in the look (locked). Recommendation: only the plumbing: one `renderHtmlToPdf(html, options)`
facade over `withChromiumPage`, one asset inliner. Confidence LIKELY because only entry points of each engine were read. Complexity: Medium.

#### F-RCT-007 — The careers form and joining form size gates rely on headers or downstream checks

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** LIKELY · **Complexity** Low · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

Files: `app/api/public/apply/route.ts:110,128,158` (the multipart is parsed in full, the CV is copied into a Buffer, and the size cap
`maxInboundCvBytes()` is applied later inside `submitWebsiteApplication`, advertised only as `maxBytes` in the schema, `website-apply.ts:444`);
`app/api/public/offer-acceptance/[token]/route.ts:55` (413 only from the declared `content-length`, comment says the proxy cuts at 10 MB). The
proxy cap makes this safe in production (stated in the route comment), so the exposure is a path that bypasses the proxy and the rate limit being
the only guard (10 applications an hour per address; 10 per link and 30 per address an hour for the joining form). Confirm by: reading
`proxy.ts` body-limit matcher for `/api/public/apply`. Fix: refuse by `content-length` before `formData()` in the apply route as the joining route does.
Complexity: Low.

#### F-RCT-008 — Hand-off after the employee insert is best-effort with no reconciler

**Priority** P1 · **Severity** Medium · **Class** Integration · **Confidence** VERIFIED · **Complexity** Medium · **Session** S05 — Workflow and hand-off fixes · **Status** Fixed (#360) · re-checked 19 Nov

Files: `offers/joining-form-service.ts:718-775`, `app/api/public/offer-acceptance/[token]/route.ts:81-87`, `recruitment/offer-outcome-sync.ts:122-160`.
Sequence: claim the offer (`:623`), insert the employee via HR's own chain (`:690`), then file ID photos, stamp the offer accepted (`:725`), insert the
`offer_acceptances` audit row (`:739`), provision the login (`:763`), open mailboxes (`:774`), and (in the route) mark the offer hired and move the
candidate to hired (`recordHireFromOfferLetter`, errors logged as `offer_hire_sync_failed`, returning `candidate: "error"`). Each step catches
its own error and logs; none is retried and a repo search finds no sweep that re-runs them (the only reference to `offer_hire_sync_failed` is the
logger). Impact: an employee exists while the offer still reads "sent" (claim held, stamp missing), the candidate stays in an earlier status, or the
acceptance audit row (with the IP hash and the typed values) is missing; a failure to open the mailbox is announced by the mailbox helper only. HR
finds out from logs. Fix: a daily reconciliation check (the repo already has `reconciliation/checks/recruitment.ts`) listing offers with an
`employee_hr_id` and no accepted stamp, accepted offers with no `offer_acceptances` row, and candidates of hired offers not hired. Complexity: Medium.
Acceptance: each of the three disagreements appears in the existing check output. Tests: seed each disagreement.

#### F-RCT-009 — Interview CV upload trusts the declared type and uses its own size number

**Priority** P2 · **Severity** Medium · **Class** Functional · **Confidence** VERIFIED · **Complexity** Low · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

File: `interview-calendar.ts:1715` (`CV_UPLOAD_LIMIT_BYTES` = 10 MB), `:1730-1738` (accepts a known MIME or falls back to the file extension, no content
sniff). The same module family elsewhere uses `maxInboundCvBytes()` (15 MB), the careers form advertises that number, and `hiring-documents/file-storage.ts:17`
sets 15 MB again. Impact: a 12 MB CV that the WhatsApp bot and careers form accept is refused when booked from the calendar; a renamed file is stored
(opened later in a worker thread with a 384 MB ceiling, which limits damage). Fix: use `maxInboundCvBytes()` and share the type check with
`detectCvFileKind` (`cv-file-kind.ts:8`). Complexity: Low.

#### F-RCT-010 — Acceptance can be blocked by the two vacancy models disagreeing

**Priority** P2 · **Severity** Medium · **Class** Functional · **Confidence** LIKELY · **Complexity** Medium · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-034 #382) · not re-checked

File: `offers/joining-form-service.ts:244-258,586-590`: the form needs an open `position_vacancies` row and the seat's organogram state to be open, otherwise the
submit stops and HR is told with `announceJoiningFormBlocked`; the candidate is shown a refusal. `docs/area-unification/vacancy-models.md` says the two
models were once out of step for three weeks and a drift reconciler exists (`au.f_line_area_occupancy_drift`). Impact: a candidate who has accepted by
email meets a "could not complete" screen if the seat state lags; HR must repair data before the candidate can proceed. Confirm by: a production count of
offers `sent` whose vacancy is open but whose seat reads occupied. Fix: surface the exact blocker to HR on the offer row (not only a notification) and
offer "retry the form now" after repair. Complexity: Medium.

#### F-RCT-011 — 34 mutating handlers have no permission call in the route file

**Priority** P2 · **Severity** Medium · **Class** Security · **Confidence** LIKELY · **Complexity** Medium · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

List (all POST/PUT/PATCH/DELETE with no `requireRecruitmentAccess`, `assertPermission`, workspace or paper gate in the file): 26 interview-calendar routes
(bookings and sub-routes, links, interview-shares, poll-sets, polls, requests, sessions, shares), 4 `mr-hiring/[candidateId]` routes (book, polish,
recommendation, result), `cv-lifecycle/share-links`, `hiring-pack/[hrId]/facts`, `public/apply`, `public/offer-acceptance/[token]`,
`whatsapp/embedded-signup/exchange`. I opened five and each delegates correctly: `bookings/route.ts` through `interviewCalendarCaller`
and `requireCalendarAccess` (`interview-calendar.ts:407,428-440`), `cv-lifecycle/share-links/route.ts:20,38` with `assertPageOpenForRole` and the
domain's `recruitment:export` check, `hiring-pack/[hrId]/facts/route.ts:55-57` with `assertMaySaveEmployeeFacts`, `mr-hiring/.../book/route.ts` with
`assertCandidateVisible` plus `bookMrInterview`'s own gate, and the three public ones with credentials. The other 21 interview-calendar and 3 mr-hiring
routes were not each traced to their domain call. Impact: the pattern is sound but a future route can omit the gate and nothing local shows it. Fix:
name the gate in each route (a one-line `assertCalendarAccess(caller, need)` call) and add a test that every mutating route imports a recognised
gate. Complexity: Medium.

#### F-RCT-012 — Uploaded file type checks are declared-type only for hiring photos

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** LIKELY · **Complexity** Low · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

Files: `offer-acceptance/[token]/route.ts:20` (`entry.type` taken as the content type), `joining-form-service.ts:492,546` (extension from declared type),
`hiring-documents/file-storage.ts:22-24` (allow-list on declared type). The scan pipeline decodes images with sharp (`document-scan.ts`), which rejects
non-images. Impact: low (private bucket, decoded by sharp for filed copies). Fix: a magic-byte sniff in the one storage function. Complexity: Low.

#### F-RCT-013 — Two import paths and two error shapes in the recruitment API

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

`app/api/recruitment/_lib/http.ts` provides `recruitmentApiError`, `assertSameOriginMutation`, `readJsonObject` and is used by 151 of 154 handlers (3 do not:
`candidates/[id]/cv-extract/route.ts`, `cv-lifecycle/share-links/route.ts:23-27,42-49` re-implements the `toApiError`/403 mapping inline,
`interview-calendar/ics/[token]/route.ts`); `share-links` also imports `assertSameOriginMutation` from `@/lib/security/api-csrf` while the others import it through
`_lib/http`. Impact: error bodies differ (`error: "forbidden"` vs the shared shape). Fix: use the shared helper. Complexity: Low.

#### F-RCT-014 — Near-duplicate handler families

**Priority** P3 · **Severity** Low · **Class** Architecture · **Confidence** LIKELY · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

Observed families that could take one parameterised route (not recommended unless a handler is next touched): single versus bulk pairs
(`candidates/ask-again` vs `candidates/[id]/ask-again`, `notify-manager` pair, `status`/`bulk-status`/`revert-status`/`bulk-reject`), the four poll families
(`bookings/[id]/polls`, `sessions/[id]/polls`, `poll-sets`, `polls/[id]`), two Zoom routes (`bookings/[id]/zoom`, `sessions/[id]/zoom`), two invitation
routes (`invitation` and `invitations`) and two insights routes, `applications/[id]/offer-letter` and `candidates/[id]/offer-letter`. Honest verdict on the 154:
the size is justified. Handlers average 57 lines and delegate to domain functions; the singular/bulk pairs differ in validation and the 50-per-press
ceiling (`candidates/ask-again/route.ts:19-34`). The only real redundancy is in naming. Complexity of merging: Medium, benefit small.

#### F-RCT-015 — Vacancy model difference is not stated on screens

**Priority** P3 · **Severity** Low · **Class** Functional · **Confidence** VERIFIED (19 Nov) · **Complexity** Low · **Session** S09 — Interface standardization · **Status** Still holds · re-checked 19 Nov

Recruitment reads open seats from `position_vacancies` (`vacancy-options.ts:6,198`) and org shape from `au_v_org_tree` (`:112`); the autopilot opens one
requisition per seat (`requisition-autopilot.ts:32`). I found no screen text explaining that "open vacancy" (recruitment) and "vacant seat" (organogram) are
two records. Confirm by: a browser look at the vacancy picker and the organogram vacancy rows.
- **19 November 2026 — Verified by data; still holds.** Production has 23 vacant seats and 23 open vacancies, but they do not pair up: 2 open vacancies have no seat, and 2 vacant Medical Representative seats have no open vacancy. The recruiter's picker reads only open vacancies (`src/lib/recruitment/vacancy-options.ts:200`), so those two seats cannot be chosen when a CV is sent, and both screens say “Open Vacancy” (`org-chart.tsx:359`), so the difference cannot be seen. Severity on re-check: Medium (the register keeps the audit's Low). Owner question: should the two seats be recruited for, and do the two unlinked vacancies belong to a seat? The browser look is still not done.

#### F-RCT-016 — Email signature address is permanent and unmetered

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked

`email-signature/signature-token.ts:38-43`: the sealed token is deterministic per person (nonce derived from the id), so it can never be revoked or rotated
except by changing `PHOENIX_AUTH_SECRET`, and `signature.png/route.ts:16-27` renders on every request with no rate limit or cache header read. Exposure is
what a signature says to every recipient anyway (comment in the route); the cost is CPU per request. Fix: cache the rendered picture and add an address bucket.
Complexity: Low.

### Payroll and money — `modules/payroll-money.md`

#### F-PAY-001 — Downloading the bank-transfer files and finance sheets of a payroll run writes no audit row and has no rate limit

**Priority** P1 · **Severity** High · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Fixed (#318) · re-checked 19 Nov

- **Files and lines:** `app/api/automated-payroll/finance/fab-download/route.ts:8-25`, `.../cib-download/route.ts`, `.../download/route.ts`, `app/api/automated-payroll/runs/[runId]/sheet/route.ts`; `src/lib/automated-payroll/run-service.ts:3374-3536` (no audit call in `buildFinanceSheet`, `buildFabSheet`, `buildCibSheet`, `buildRunSheet`); compare `app/api/payroll/[id]/bank-file/route.ts:64-79`; registry `src/lib/security/access-registry.ts:1619-1622`.
- **Description:** the Automated Payroll bank-transfer files (FAB, CIB), the finance sheets and the run sheet carry every employee's account and pay, and are the files the month is executed from. Downloading one writes no audit row and has no rate limit.
- **Evidence:** the thirteen `writeAutomatedPayrollAudit` calls in `run-service.ts` (lines 567-3141) all sit in lifecycle functions; none is in the download builders. The legacy bank file writes an audit row (`bank-file/route.ts:67`, "audit 2026-10-23, F-21"), and the outstation export rate-limits (`export/route.ts:76`). The registry marks these four routes `audit: { required: true, classification: "export" }`, but `tests/access-registry-coverage.test.ts:106-183` only checks that the flag and a classification exist; nothing enforces that the handler writes the row.
- **Root cause:** the audit control was added to the legacy route after an audit finding and was not carried to the newer engine; the registry flag is declarative.
- **Business impact:** after the fact nobody can say who took the bank file, when, or how many times; a leak of the file cannot be traced.
- **Recommended fix:** write one audit row per download (actor, run, scope, row count, total, file name), best-effort like the legacy route, and add the export rate limit. Make the registry test assert the call exists for `required: true` export entries.
- **Possible side effects:** a log table grows by one row per download; a failed audit write must not block finance.
- **Complexity:** Low.
- **Acceptance criteria:** each of the five download routes leaves a row naming actor and run; a second download inside the limit window is refused with a readable page.
- **Regression tests needed:** route-level test that a successful download writes one row; registry test that every `required` export has an audit call.

#### F-PAY-002 — Held-salary balances are rebuilt from a log row whose write is allowed to fail silently

**Priority** P0 · **Severity** High · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Medium · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Fixed (#312) · re-checked 19 Nov

- **Files and lines:** `src/lib/automated-payroll/audit.ts:18-54`; `src/lib/automated-payroll/run-service.ts:2899-2904` (phase write), `2943-2986` (published audit row); reader `src/lib/automated-payroll/held-settlements.ts:440, 481`; `supabase/migrations/20260912010000_payroll_audit_trail_append_only.sql:1-20`.
- **Description:** who is still owed held salary is reconstructed from the `automated_payroll_audit` row whose action is `published`. That row is written best-effort, after the run is already marked published; `writeAutomatedPayrollAudit` catches and logs every error. Only the Part 2 stamp uses the required writer (`run-service.ts:2177`).
- **Evidence:** `loadHeldBalances` returns early with `[]` when `newestPublishedDetailByRun()` finds no row (`held-settlements.ts:440-441`); the migration comment states the held balances are rebuilt from these rows ("Losing those rows does not lose a record of a payment — it loses the payment").
- **Root cause:** the money ledger is stored in a log row whose write is non-fatal.
- **Business impact:** if that one insert fails (database blip after the batch commit), a published month has no held record and the held people silently disappear from every later release offer. A loud log line exists, so this is recoverable only if someone reads it.
- **Recommended fix:** write the `published` row with the required writer inside the claim, before the phase write, or write the held roster to its own table in the same step. At minimum retry the insert and surface a failure on the run.
- **Possible side effects:** a publish that cannot record its roster would now refuse; the claim-lost recovery text must still be right.
- **Complexity:** Medium.
- **Acceptance criteria:** a publish whose audit insert fails either fails visibly or is retried; held balances for that run still load.
- **Regression tests needed:** break the audit insert after the phase write and assert the held balance is still reconstructable.

#### F-PAY-003 — A deduction decision overwrites the previous one with no history row

**Priority** P1 · **Severity** Medium · **Class** Database · **Confidence** VERIFIED · **Complexity** Low · **Session** S03 — Database integrity and recovery · **Status** Fixed (#309) · re-checked 19 Nov

- **Files and lines:** `src/lib/deductions/service.ts:1885-1897`; `:325-375`; `supabase/migrations/20260725130500_deductions_module_publish.sql:94-115, 204`.
- **Description:** a deduction decision is an upsert on `deductions_decisions` (one row per candidate), so the previous decision is overwritten. The only trail is a generic `audit_logs` row carrying `newValues` and no `oldValues`; `deductions_audit` is written only by `supersedeCandidate` and the publish RPCs, never by `recordDecision`. The generic writer swallows failures (`src/lib/admin/audit.ts:555-568`).
- **Evidence:** the audit call at `service.ts:1891-1897` has no `oldValues`, although `existingRow` (status, applied value, amount) is in scope at `:1840-1855`. Compare the outstation approval, which records `oldValues` (`outstation/service.ts:3796-3808`).
- **Business impact:** "what did this deduction charge before he changed it, and who changed it" needs the chain of `newValues` rows to be complete; a missing row cannot be rebuilt. Payroll charges the decision, so this is the money-driving record.
- **Recommended fix:** write the previous status, value and amount with every decision, to `deductions_audit` (append-only) with the required writer.
- **Complexity:** Low. **Possible side effects:** more rows in a table already protected as append-only.
- **Acceptance criteria:** every decision change shows before and after.
- **Regression tests needed:** decide twice, assert two rows each with before and after.

#### F-PAY-004 — A deduction decision can overwrite a candidate that a publication locked a moment earlier

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** LIKELY · **Complexity** Medium · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Worked on (#333) · not re-checked

- **Files and lines:** `src/lib/deductions/service.ts:1783-1785` (lock check) and `:1885` (write); trigger `supabase/migrations/20260725115137_deductions_module.sql:121-143` guards the candidate, not the decision.
- **Description:** `recordDecision` reads `locked_at`, then reads the existing decision, then upserts, with no expected-version or compare-and-swap. A publication that locks the candidate between the read and the write, or a second tab, is overwritten (last writer wins). Outstation approval, by contrast, requires `expectedRevision` (`outstation/service.ts:3719`).
- **Evidence:** the trigger named above fires on `deductions_candidates` only; no trigger on `deductions_decisions` checks the candidate's lock.
- **Root cause:** the lock rule is enforced in the app, and the decision table has no revision.
- **Business impact:** a decision could change the amount payroll charges for a line already published to the employee's portal. Only one Super Admin exists today, so exposure is a double click or two tabs.
- **Recommended fix:** add a decision revision (the `updated_at` the reviewer saw) and refuse a stale write; add a trigger refusing a decision write while the candidate is locked.
- **Complexity:** Medium. **Acceptance criteria:** a decide carrying a stale revision returns 409. **Regression tests needed:** two decisions with the same revision, second refused.

#### F-PAY-005 — A dispute decision is five or six separate writes, with the 'decided' event written last

**Priority** P1 · **Severity** Medium · **Class** Reliability · **Confidence** VERIFIED · **Complexity** High · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Fixed (#333) · re-checked 19 Nov

- **Files and lines:** `src/lib/dispute-center/deduction.ts:544-548` (decided check), `600-683` (withdraw, record, push), `729-763` (refund), `765-785` (decided event written last).
- **Description:** a dispute decision is five or six writes (withdraw line, record decision, push line, recommend or cancel refund, write event, notify) with compensating code for the first failure only. "Already decided" is read from events before any write, and the `decided` event is written after the money moves.
- **Evidence:** the guard at `:544` and the event at `:781` are separate statements with no lock between them.
- **Business impact:** a double submit, or a failure after the money changed but before the event, leaves the case reading open while payroll already charges the new figure; deciding again measures against the changed state (the file's own comment at `:540-542` describes exactly that hazard). The one-live-refund rule is a database constraint, which limits the worst case.
- **Recommended fix:** take a per-case advisory lock, or move the decide into one database function; write the event first as the claim.
- **Complexity:** High. **Acceptance criteria:** two simultaneous decides produce one decision and one refund. **Regression tests needed:** concurrent decide, and a failure injected after the decision write.

#### F-PAY-006 — Three rounding conventions for money that disagree at half-piastre boundaries

**Priority** P2 · **Severity** Medium · **Class** Code quality · **Confidence** LIKELY · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Files and lines:** `src/lib/payroll/money.ts:13-16` (adds `Number.EPSILON`); `src/lib/outstation/service.ts:406-408` (`Number(value.toFixed(2))`); `src/lib/daily-deductions/compute.ts:17-19` and `lines.ts:14` (`Math.round(x*100)/100`); 63 more inline `Math.round(... * 100) / 100` in payroll, automated-payroll, deductions, dispute-center, outstation and daily-deductions; helper `roundCurrency` is imported in 39 files.
- **Description:** three rounding conventions coexist. They disagree at half-cent boundaries (`Math.round(1.005*100)` gives 100, `toFixed(2)` gives "1.00", the epsilon form gives 1.01) and on negatives.
- **Business impact:** the same figure computed in two places (an on-screen total versus an export, or a day-rate amount in Daily Deductions versus the Deductions module) can differ by 0.01 per row, which shows up as a reconciliation difference. The reconcile tolerance is 0.5 (`expense-reconciliation.ts`), so it would not be flagged. The file comment at `money.ts:7-10` already names the consolidation as a deferred cleanup.
- **Recommended fix:** one shared money helper (integer piastres or a decimal type like `src/lib/calculator/decimal.ts`) and a lint ban on the inline form; move sums to integer piastres.
- **Complexity:** Medium. **Possible side effects:** figures can move by 0.01 on some rows; run the reconcile command before and after.
- **Acceptance criteria:** one helper; a test pins half-cent and negative behaviour. **Regression tests needed:** parameterised rounding test used by every caller.

#### F-PAY-007 — The incentive a person is shown is computed on read and stored nowhere

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S06 — Sales truth and data consistency · **Status** Its recommendation worked on (REC-066 #401) · not re-checked

- **Files and lines:** `src/lib/incentives/` (no `.from(` call in any file); `src/lib/automated-payroll/step-definitions.ts:595` (`incentive` is a typed money column); no import of `incentives/` anywhere in `src/lib/automated-payroll` or `src/lib/payroll`.
- **Description:** the incentive a person is shown (portal tab) is computed on read and stored nowhere. There is no approval, no payout record and no link to the payroll Additions column where HR types the incentive by hand. The owner ruled that typed additions have no ceiling; that is not questioned here.
- **Business impact:** nothing records what the system calculated for a person in a semester, so "paid versus calculated" cannot be reconciled and the figure on the portal can change after the fact when the closing is restated.
- **Recommended fix:** persist the calculated figure per person per semester at a named moment, behind approval, and add a read-only reconciliation beside the typed Additions (the same pattern as the expenses-against-payslips tab). Do not touch the locked scheme.
- **Complexity:** High. **Acceptance criteria:** a stored figure with its inputs and revision; a report of calculated versus paid. **Regression tests needed:** snapshot stays after a closing restatement.

#### F-PAY-008 — A rep's incentive achievement may not read the published closing the way a manager's does

**Priority** P2 · **Severity** Medium · **Class** Integration · **Confidence** REFUTED (19 Nov) · **Complexity** Medium · **Session** S06 — Sales truth and data consistency · **Status** Not a defect (checked in #401) · re-checked 19 Nov

- **Files and lines:** `src/lib/employee-portal/service.ts:3792-3822`; `src/lib/incentives/closing-semester-achievement.ts:1-60`.
- **Description:** a manager's semester achievement is read from the published closing; a rep ("own bound") keeps the portal per-person rows (`allTimeTrend`). The 2026-10-26 incident (60.5% versus 55.8%) came from exactly this divergence for managers. I did not confirm that the rep path reads published months only or that its direct-order handling equals the closing.
- **Business impact:** a rep's pay figure could differ from Monthly Closing for the same months.
- **Recommended fix:** confirm; if different, route reps through the same closing reader or add a parity check to the reconciliation cron.
- **Complexity:** Medium. **Acceptance criteria:** a rep's total equals the closing total for the same rows. **Regression tests needed:** parity test per bound kind.
- **19 November 2026 — Refuted (checked in #401).** A rep's figures come from the closing engine, cut to the months published per line (`src/lib/employee-portal/portal-sales-canonical.ts:222-239`), and `tests/incentive-shown-figures.test.ts:163-169` pins it. One latent difference remains: the rep path divides all sales in the semester window, while the managers' path counts only months that carry a target. It cannot bite today, because every line has a target in every month from July to October 2026. Owner question, his alone: when a semester month has sales but no target, should a rep's figure count those sales? Severity on re-check: Low (latent).

#### F-PAY-009 — Three producers write salary batches, and one approves outside the legacy workflow

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Files and lines:** `src/lib/automated-payroll/run-service.ts:2560-2579` (`finalizeApproved`) versus `src/lib/payroll/service.ts:1749-1819` (`runPayrollWorkflow`, registry transition plus required audit row); `app/api/payroll/[id]/workflow/route.ts:46`.
- **Description:** three producers write `salary_batches` (batch upload, Copilot, Automated Payroll). Automated publish sets the batch to `approved` with a direct update, without the `payroll:approve` permission, the workflow registry transition or the generic `payroll_batch` audit row; its record is in `automated_payroll_audit` and `salary_batches.approved_by`.
- **Business impact:** "who approved this batch" has two answers depending on engine; tools reading `audit_logs` for `payroll_batch` approvals miss Automated Payroll months.
- **Recommended fix:** write the same generic audit row at publish, and document the supported producer; plan to retire the legacy upload path once unused.
- **Complexity:** Medium. **Acceptance criteria:** every approved batch has one `payroll_batch` audit row. **Regression tests needed:** publish test asserts the row.

#### F-PAY-010 — A replace-everything publish route is still live with no caller

**Priority** P2 · **Severity** Medium · **Class** Functional · **Confidence** LIKELY · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Files and lines:** `app/api/admin/daily-deductions/publish/route.ts:26-55`; `supabase/migrations/20261012132430_daily_deductions_per_line_release.sql:303-310` (supersedes the whole published snapshot); registry `access-registry.ts:567`.
- **Description:** the replace-everything publish route is still live and has no caller in `app/` or `src/components`; the owner ruled that release merges and never replaces (`payroll.md`, first Production hook).
- **Business impact:** a direct call by the Super Admin session, or a stale client, supersedes every line released one at a time.
- **Recommended fix:** retire the route or require an explicit "replace" confirmation with a line-count diff.
- **Complexity:** Low. **Acceptance criteria:** no route can supersede the snapshot without naming what is dropped. **Regression tests needed:** route test.

#### F-PAY-011 — An expense approved after its payout month was published is picked up by no later run

**Priority** P2 · **Severity** Medium · **Class** Integration · **Confidence** LIKELY · **Complexity** Low · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Its recommendation worked on (REC-029 #337) · not re-checked

- **Files and lines:** `src/lib/automated-payroll/recommend.ts:534`, `expense-reconciliation-server.ts:64`, `expense-stamp.ts:122`, `src/lib/outstation/expenses.ts:739`.
- **Description:** payroll selects outstation expenses by the trip's own payout month. A trip approved after its payout month was published is read by no later run, and nothing carries it forward. The expenses-against-payslips tab reports gaps but only when opened, and its "may have been carried" is an inference.
- **Business impact:** an approved claim can be reimbursed to nobody, silently.
- **Recommended fix:** a scheduled read-only check that lists approved, unpaid claims whose payout month is published, surfaced in the System Audit daily message. Payroll and expenses stay separate modules.
- **Complexity:** Low. **Acceptance criteria:** such a claim appears in the daily report. **Regression tests needed:** fixture of an approved claim in a closed month.

#### F-PAY-012 — The payroll transition engine, publish, money rules and workbook builders sit in single very large files

**Priority** P2 · **Severity** Medium · **Class** Code quality · **Confidence** VERIFIED · **Complexity** High · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Worked on (#337) · not re-checked

- **Files (lines):** `src/lib/outstation/service.ts` (7,842), `src/components/payroll/payroll-dashboard.tsx` (4,076), `src/lib/automated-payroll/run-service.ts` (3,536), `src/components/outstation/mobile-outstation-wizard.tsx` (2,830), `src/lib/automated-payroll/recommend.ts` (2,388), `app/api/payroll/template/route.ts` (1,947), `src/lib/deductions/service.ts` (1,947), `src/lib/employee-portal/service.ts` (5,629), `src/lib/payroll/service.ts` (1,823).
- **Description:** the transition engine, the publish, the money rules and the workbook builders sit in single files. `run-service.ts` mixes lifecycle, exports, finance sheets and notifications; a 1,947-line API route builds the whole payroll workbook.
- **Business impact:** each change needs the whole file in mind; review is slow and a rule can be missed (the memory index shows repeated incidents of a rule stated in a comment and implemented half).
- **Recommended fix:** split by responsibility (lifecycle, publish, finance exports, step save) behind the existing exports; move the template builder out of the route into `src/lib/payroll/`.
- **Complexity:** High. **Possible side effects:** import-path churn; do it behind the existing tests.
- **Acceptance criteria:** no money file over about 1,500 lines. **Regression tests needed:** the existing 305 tests unchanged.

#### F-PAY-013 — About 40 payroll handlers carry no guard in the route file — the guard is the service's first call

**Priority** P3 · **Severity** Low · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Medium · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

- **Files and lines:** `app/api/automated-payroll/runs/[runId]/publish/route.ts:11-22`, `app/api/admin/outstation/held-requests/route.ts:17-34`, `.../[id]/recalculate-distance/route.ts:25-68`, `app/api/dispute-center/cases/[kind]/[ref]/decide/route.ts:20-61`; registry entries use `permission: null, guard: "domain-helper"`.
- **Description:** about 40 handlers in the cluster have no guard in the route file; the guard is the service's first call. Every one I opened has it, so this is not a hole, but a new route that forgets the call has no second line of defence, and `unauthenticatedSessionResponse` is the only route-level check on held-requests.
- **Recommended fix:** a route wrapper that requires a declared guard, and a test that fails for a route with neither a route guard nor a registry domain-helper entry naming a function that exists.
- **Complexity:** Medium. **Regression tests needed:** registry-versus-handler parity test.

#### F-PAY-014 — Publish computes its figures before taking the claim, and a claim older than 15 minutes can be taken over

**Priority** P3 · **Severity** Low · **Class** Reliability · **Confidence** LIKELY · **Complexity** Low · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Its recommendation worked on (REC-038 #333) · not re-checked

- **Files and lines:** `supabase/migrations/20260912050000_automated_payroll_run_transition_claim.sql:51` (15-minute lapse); `run-service.ts:2658-2686` (assembly and gates) before `:2764` (claim).
- **Description:** publish assembles rows and runs every gate before it takes the claim, so the figures written come from a read a few seconds old; a claim older than 15 minutes can be taken over while its first holder is still writing. The stamp comparison and the claim-lost message cover the common cases.
- **Business impact:** a very slow publish (database stall) could be overtaken by a cancel or reopen; the recovery text warns the operator to reconcile by hand.
- **Recommended fix:** re-run the stamp comparison under the claim, and have a long transition renew its claim.
- **Complexity:** Low. **Regression tests needed:** claim-expiry test.

#### F-PAY-015 — A second approve on an accepted expense claim re-runs the push to payroll

**Priority** P3 · **Severity** Low · **Class** Functional · **Confidence** VERIFIED (19 Nov) · **Complexity** Low · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Fixed (#315) · re-checked 19 Nov

- **Files and lines:** `src/lib/outstation/service.ts:3706-3716`.
- **Description:** an approve on a claim already accepted skips the workflow registry check, so a second approve re-runs the push to payroll. The in-payroll check at `:3697-3699` stops it after import; before import it relies on the push being idempotent, which I did not read.
- **Recommended fix:** confirm the push is an upsert keyed on the request; otherwise refuse a re-approve of an unchanged accepted claim.
- **Complexity:** Low.
- **19 November 2026 — Fixed (#315, REC-035).** Approving a claim that is already accepted, with no new comment and its payroll row already queued, now returns “already approved” with no write, push or audit row (`src/lib/outstation/service.ts:3726-3751`). A re-approve that carries a comment still pushes, but the push upserts on the trip (`src/lib/outstation/expenses.ts:1198`), so it changes nothing.

#### F-PAY-016 — A run can be cancelled in 'ready', after finance may already have executed the bank files

**Priority** P3 · **Severity** Low · **Class** Functional · **Confidence** VERIFIED · **Complexity** Low · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Worked on (#343, #341, #315) · not re-checked

- **Files and lines:** `src/lib/automated-payroll/run-service.ts:667-692`; `app/api/automated-payroll/runs/[runId]/cancel/route.ts`.
- **Description:** cancelling a run is allowed in `ready`, when finance may already have executed the bank files; the carry-forward is released but nothing warns that money may have left. Step saves in `ready` are refused with exactly that reasoning (`:1080-1097`).
- **Recommended fix:** the same refusal or an acknowledgement token for cancel in `ready` once a finance file has been downloaded (which needs F-PAY-001 audit rows).
- **Complexity:** Low.

#### F-PAY-017 — Step saves write draft rows with no per-row version

**Priority** P3 · **Severity** Low · **Class** Database · **Confidence** LIKELY · **Complexity** Medium · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Its recommendation worked on (REC-038 #333) · not re-checked

- **Files and lines:** `src/lib/automated-payroll/run-service.ts:1224-1257`.
- **Description:** step saves write draft rows without a per-row version, so two sessions editing the same step overwrite each other. The per-cell history table records who wrote what and mitigates the loss of trace.
- **Recommended fix:** a row `updated_at` check on save. Exposure is low while one Super Admin exists.
- **Complexity:** Medium.

Totals: Critical 0 · High 2 · Medium 10 · Low 5.

### Sales and closing — `modules/sales.md`

#### F-SAL-001 — Five readers compute sales from the fact rollup, not the closing — area figures can differ from the published month

**Priority** P1 · **Severity** High · **Class** Architecture / Integration · **Confidence** VERIFIED (raised from LIKELY on 19 November 2026) · **Complexity** Medium · **Session** S06 — Sales truth and data consistency · **Status** Partly fixed (#388) · re-checked 19 Nov

- **19 November 2026 — measured.** For October 2026, line totals agree to the piastre, but 2,402,854 EGP
  (16.3% of company value) shows in a different area on the Source of Sales dashboard than in the
  published closing. That is 41.4% of Pedia, 40.7% of Anti Infective and 5.0% of CNS; September is 9.0%.
  The worst case is Pedia Qalubeya: 1,153,322 on the dashboard against 73,405 in the closing. The causes
  are El Qema, EPDA rule 2, the CNS Office respread at read time and the city split. The nightly truth
  check from #388 adds the closing's store split back in, so it cannot see the gap. Full figures:
  `PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`, section 8.
- Files: `src/lib/sales/sos-dashboard.ts:1-9,575-578`; `supabase/migrations/20261023170300_phx_exec_sos_trend_prices_each_product_once.sql:90,151`; `src/lib/sales/sos-report-delivery.ts:23,110`; `src/lib/sales/sos-bi-workbook.ts:21`; `src/lib/crm/brick-coverage.ts:5,261`; `src/lib/market-awareness/tracking.ts:20`; `src/lib/sales/sales-truth-report.ts:1-20`; `app/api/cron/` (no truth-check cron).
- Description: the monthly closing is the declared single source, but five readers compute sales from `source_of_sales_fact_rollup` instead of the closing's distributor-product rollup: the Source of Sales dashboard (admin and portal), the CEO and Super Admin BI workbook that is emailed when every line of a period is published, the CRM brick coverage board (units), and market-awareness tracking. The SoS dashboard states it is "NOT the closing-sheet/targets pipeline" and applies no city split, Office respread, bulk allocation or El Qema distribution, so its area, region and brick totals can differ from the published closing for the same month, while its company total is meant to agree.
- Evidence: the header comment and RPC names in `sos-dashboard.ts`; `from public.source_of_sales_fact_rollup` in the RPC; `getSosDashboard` called by the report delivery; the truth check compares SoS to the closing "areas untouched" and is run only from a page, `app/api/sales/truth-check/route.ts`, and `scripts/check-sales-truth.ts`, with no scheduled run (cron folder listing). The email to the CEO therefore carries a figure the closing does not print at area level.
- Root cause: the SoS analytics predate the closing's allocation rules and were left as a separate read.
- Impact: a manager can see two different area numbers for the same published month on two screens, and the CEO's emailed workbook may not match the closing he reads. Not confirmed numerically here.
- Fix: decide per reader whether it is a declared carve-out (record it beside the three existing ones) or must read the closing; at minimum label the SoS and BI area figures as "before allocation", and schedule the truth check with an alarm.
- Side effects: relabelling touches the portal wording rules (`sos-portal-words.ts`). Complexity: Medium (label and schedule) to High (re-source).
- Acceptance: for a published month, every area figure on SoS dashboard, the BI workbook and the closing agree or the screen says why; the truth check runs on a clock and alerts on a non-zero difference.
- Tests: a reconciliation test of SoS area totals against `phx_closing_distributor_product` after allocation; a cron registration test.
- To confirm: run the truth check on production for September and October 2026.

#### F-SAL-002 — The fingerprint of an uploaded sales file is computed but never stored

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S06 — Sales truth and data consistency · **Status** Its recommendation worked on (REC-069 #403) · not re-checked

- Files: `src/lib/sales/sales-upload.ts:569-584,637-640`; `src/lib/sales/normalizer/multi-file.ts:86-90`; `src/lib/sales/upload-validation.ts:623`.
- Description: each upload computes a SHA-256 digest and row, quantity and value fingerprint, but only to refuse "the same sheet twice" inside one multi-file upload. The digest is never stored on the batch. Across uploads, protection is "a validated sheet for this distributor and period already exists", so an identical file uploaded under a different month, or after the first is deleted and re-created under another distributor code, is not detected by content.
- Evidence: no persisted digest column found in the batch writers; the owner's own rules record IS-S 2026-04 and 2026-05 as the same file (`sales-imports.md`), which is the incident this gap allows.
- Impact: a doubled month stays possible until someone notices; it is currently handled by hand.
- Fix: store the file digest and fingerprint on `source_of_sales_import_batches` and warn (not block) on an identical digest in any other period or distributor.
- Complexity: Low to Medium. Acceptance: re-uploading a stored file under another month shows a named warning. Tests: duplicate-digest test per front door.

#### F-SAL-003 — Three import front doors write the same tables, so each money rule must be wired three times

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S06 — Sales truth and data consistency · **Status** Worked on (#395) · not re-checked

- Files: `src/lib/sales/sales-upload.ts`, `src/lib/sales/normalizer/service.ts`, `src/lib/sales/monthly-distributor-import.ts`; rule text in `.claude/rules/sales-imports.md` (EPDA deduction, first bullet).
- Description: three ingestion pipelines write the same batch and row tables (flat upload, Source Normalizer, monthly engine), and the EPDA deduction rule has to be called from "BOTH `persistNormalizedBatch` and `persistDistributorSalesUpload`". A new money rule added to one persist path and not the other silently changes only some uploads. The "two readings" refusal is likewise kept in three places ("the monthly engine, the weekly parser and the old flat upload alike").
- Impact: drift between paths on any future rule. Fix: one persist function with the money rules, called by all three. Complexity: High. Tests: one parity test that stores the same sheet through each door and compares rows.

#### F-SAL-004 — Database calls inside loops on the mapping-save and address-heal paths — up to 2,000 in sequence

**Priority** P2 · **Severity** Medium · **Class** Performance · **Confidence** VERIFIED · **Complexity** Medium · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

- Files: `src/lib/sales/normalizer/mapping.ts:250-252` (one `sos_backfill_import_rows_from_customer_map` RPC per saved row inside `for (const row of rows)`); `src/lib/sales/normalizer/customer-map.ts:754-764` (one `writeMappingAudit` per correction) and `:830-835` (one `sos_reconcile_import_rows_from_customer_map` RPC per correction, up to 2,000 sequential re-points).
- Description: query-in-loop on the mapping save and address heal paths. The 2,000-call loop is documented and made safe (each correction queues its files as it lands), but the latency is linear in the number of corrections inside a request.
- Impact: a large mapping save can approach the request time limit; failure part-way leaves a partly healed state that the queue completes later. Fix: batch the RPC and the audit insert (array arguments, set-based). Complexity: Medium. Acceptance: a 2,000-correction heal runs in a bounded number of round trips. Tests: loop-count test with a fake client.

#### F-SAL-005 — About twelve overlapping indexes on the largest sales import table

**Priority** P2 · **Severity** Medium · **Class** Database · **Confidence** LIKELY · **Complexity** Low · **Session** S03 — Database integrity and recovery · **Status** Worked on (#344) · not re-checked

- Files: migrations creating `sos_rows_directory_covering_idx`, `sos_rows_period_value_cover_idx`, `sos_smi_valid_period_line_region_idx`, `sos_smi_fallback_brick_idx`, `sos_smi_exact_customer_idx`, `sos_rows_roi_attribution_idx`, `sos_rows_period_idx`, `sos_rows_dist_client_idx`, `sos_rows_region_area_brick_idx`, `source_of_sales_import_rows_batch_id_idx`, `_area_idx`, `_brick_idx` (all on `source_of_sales_import_rows`).
- Description: about twelve indexes on the largest import fact table, several with wide INCLUDE lists and several overlapping (`..._batch_id_idx` is a prefix of the covering batch index; `sos_rows_period_idx` is a prefix of the period covering index). Every import write and every re-point pays for all of them.
- Impact: slower uploads, re-points and brick moves, and larger storage. Not measured. To confirm: `pg_stat_user_indexes` scan counts on production. Fix: drop unused or prefix-redundant indexes after measuring. Complexity: Low. Tests: none; verify query plans of the closing and SoS RPCs afterwards.

#### F-SAL-006 — The public territory preview token is stored in clear and its lookup is not rate limited

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** LIKELY · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked

- Files: `src/lib/territory-management/preview-links.ts:108-116`; `app/api/share/territory/[token]/map/route.ts`, `.../filters/route.ts`; `app/share/territory/[token]/page.tsx`.
- Description: the public preview token (32 random bytes) is stored in clear in `territory_preview_links.token` and used as the lookup key, and the two unauthenticated routes carry no rate limit (no limiter call in either handler). The design (no passcode, mandatory expiry, frozen area list, projected response, no-index headers) is deliberate and well contained.
- Impact: a database read leak or backup exposure yields live links until expiry; each request costs a database read with no throttle. Fix: store a hash of the token and compare hashes; add a per-IP limiter. Complexity: Low. Tests: hash lookup test; limiter test.

#### F-SAL-007 — Many sales files over 1,500 lines; 44 files build workbooks while 17 use the shared kit

**Priority** P2 · **Severity** Medium · **Class** Code quality · **Confidence** VERIFIED · **Complexity** High · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- Files and sizes: `src/lib/sales/monthly-distributor-import.ts` 4,937; `monthly-closing-export.ts` 4,219 (frozen by owner); `closing-engine-fill.ts` 4,117; `closing-rep-ranking-workbook.ts` 2,177; `closing-engine-template-generated.ts` 2,085 (generated); `store-sales-city-split.ts` 1,867; `sos-dashboard.ts` 1,680; `service.ts` 1,626 (mostly legacy); `weekly/summary-workbook.ts` 3,031; `weekly/parser.ts` 2,688; `weekly/nsm-dsm-workbook.ts` 1,999; `production-planning/service.ts` 2,886; `production-planning-workspace.tsx` 3,559; `weekly-upload-workspace.tsx` 2,280; `make-it-happen-planner.tsx` 2,146; `business-review/dashboard.client.tsx` 1,859.
- Description: many files above 1,500 lines mixing parsing, persistence, validation and rendering; 44 files under `src/lib/sales` import ExcelJS while only 17 import the shared `sales-workbook-kit.ts` (300 lines). Several builders keep their own look by owner decision (premium closing, locked weekly designs), so part of this is intended; the rest is unshared helper code.
- Impact: review and change risk on the highest-stakes code. Fix: split along the seams the files already name (parse, persist, report); move shared cell and style helpers into the kit where no locked look is involved. Complexity: High. Tests: the pinned closing tests already exist; add file-level characterisation before splitting.

#### F-SAL-008 — The frozen legacy closing-sheet import still has its write functions, routes and pages

**Priority** P2 · **Severity** Medium · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- Files: `src/lib/sales/service.ts` (1,626 lines; `createSalesImport` 1,279-1,400, `replaceSalesBatch` 1,498, `deleteSalesBatch` 1,584), `import-workflow.ts`, `app/api/sales/imports/*`; `src/lib/sales/service.ts:1256-1278` (freeze flag).
- Description: the legacy closing-sheet import is closed to new writes by a constant, but its write functions, queue routes, pages and the `sales_records` and `sales_import_batches` readers remain (11,267 rows kept as the H1 pay record). `getSalesDashboard` in the same file now reads the closing, so the file mixes live and dead code.
- Impact: a reader cannot tell which parts are live; a reopened flag would write to a table no surface reads. Fix: move the live reads to a small module, archive the rest. Complexity: Medium. Tests: confirm no route reaches the dead writers.

#### F-SAL-009 — Publishing a closing does not clear the Weekly Stock or Source of Sales dashboard caches

**Priority** P2 · **Severity** Medium · **Class** Integration · **Confidence** LIKELY · **Complexity** Low · **Session** S06 — Sales truth and data consistency · **Status** Its recommendation worked on (REC-030 #400) · not re-checked

- Files: `src/lib/sales/monthly-closing-publication.ts` (publish and unpublish blocks); `src/lib/dashboard/invalidation.ts:339-360`.
- Description: publish and unpublish invalidate four cache families (store split, CRM daily forecast, achievement-stamped, Customer 360) but not the Weekly Stock cache, the Source of Sales dashboard cache (tag `sos-dashboard`, 300 s), or any email or portal snapshot. The SoS dashboard keeps unpublished months out because its period list is gated per request before the cached RPC (`sos-dashboard.ts:681-703`), so no leak was found; the remaining exposure is staleness of up to the cache lifetime after an unpublish on any reader that keys only on inputs.
- Impact: low in practice. To confirm: list every tag with `revalidate` against the publication change. Fix: one `onClosingPublicationChanged` helper that fires every tag. Complexity: Low.

#### F-SAL-010 — The customer master is split across five folders, with nine separate name-folding functions

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Medium · **Session** S06 — Sales truth and data consistency · **Status** Worked on (#396) · not re-checked

- Files: `src/lib/pharmacy-master/pharmacy-matching.ts:51` (`normalizeArabicPharmacyName`), `src/lib/geo/arabic-name-key.ts:125` (`placeNameKey`), `src/lib/geo/egypt-locations.ts:19` (`normalizeArabic`), `src/lib/sales/weekly/governorates.ts:100` (`normalizeArabic`), `src/lib/crm/campaign-contact-match.ts:79` (`normalizeContactName`), `src/lib/phoenix-crm/server/list.ts:1124` (`normalizePharmacyName`), `src/lib/phoenix-crm/google-place-rules.ts:101` (`normalizeName`), `src/lib/phoenix-crm/dictation-correct.ts:87-97`, `src/lib/reports/organogram-view-model.ts:136`.
- Description: at least nine separate Arabic and name folding functions, three of them for pharmacies. The customer master is split over `pharmacy-master` (marketing only), `customer-pharmacy-mapping` (marketing links), `customer-identity` (CRM links), `customer-360` (closing view), `pharmacy-search` (SoS map and direct-order registers) and the SoS customer map, each matching by its own rule. `pharmacy-search` borrows the normaliser from `pharmacy-master`, and `customer-identity` imports `matchedStoreKeywords` from `sales/customer-channel`.
- Impact: the same pharmacy can fold to different keys in different screens, so a match offered in one place is missed in another. Fix: one `src/lib/customer-master/` name-key module (keep each caller's tests), and one written ownership note for the five folders. Complexity: Medium. Tests: a fixture of 50 real name variants asserted identical across callers.

#### F-SAL-011 — Concurrent readers can recompute the same heavy month

**Priority** P3 · **Severity** Low · **Class** Reliability · **Confidence** VERIFIED (19 Nov) · **Complexity** Low · **Session** S10 — Performance optimization · **Status** Fixed (#542) · re-checked 19 Nov

- Files: `src/lib/sales/vs-target.ts:466-518`, `vs-target-page.ts:499-530`, `business-review/service.ts:184-194`.
- Description: three caches key on the achievement freshness stamp and one tag; the code documents that `unstable_cache` does not dedupe a miss, so concurrent readers can recompute the same heavy month. A fan-out limiter exists (`closing-load-gate.ts`, 4 at once). Needs production timings to say whether it bites. Fix: none until measured.
- **19 November 2026 — Real, and fixed after it caused an outage (#542).** At 17:52 Cairo on 18 November, 133 sales-versus-target calls in 18 seconds used up the database's API connections, and sign-in, the employee list and the error log answered 504. #542 caps the calls at 4 per process (`src/lib/sales/vs-target.ts:249-265`). Since 1 November the function ran 10,383 times, mean 292 ms, worst 4.9 seconds. The audit rated it too low; it is Low after the fix. The deploy of #542 was not read.

#### F-SAL-012 — A live route and its alarm are still named for a retired alert

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** Queued · no change seen on main

- File: `app/api/cron/mapping-guard-notify/route.ts:14-25`.
- Description: the route that runs the attribution freshness sweep is still named for the retired Mapping Guard alert, and the dead man's switch slug is `phoenix-mapping-guard-notify`; the file documents that the path stays because the external clock calls it. Naming debt only; a reader looking for the freshness job will not find it by name. Fix: add an alias route and rename after the clock is moved.

#### F-SAL-013 — Same-origin protection is global, so per-route calls are inconsistent

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

- Files: the 106 mutating handlers under the audited API groups; a scan listed many that (for example `app/api/sales/monthly-closing/publish/route.ts`, `lock/route.ts`, `database-mapping/[master]/route.ts`) do not call `assertSameOriginMutation` themselves.
- Description: same-origin enforcement is global in `proxy.ts`, so this is not an exposure; but the codebase mixes per-route and global enforcement, so a route moved out of the proxy matcher would lose it unnoticed. Fix: one test asserting the proxy matcher covers `/api/sales` and `/api/production-planning`. Complexity: Low.

#### F-SAL-014 — The Production Planner's language choice is per browser while the stored title is always Arabic

**Priority** P3 · **Severity** Low · **Class** Functional / UX · **Confidence** VERIFIED (19 Nov) · **Complexity** — · **Session** S09 — Interface standardization · **Status** Not a defect (owner rule) · re-checked 19 Nov

- Description: Production Planner choice of language is per browser in `localStorage` while the stored committed plan title is always Arabic; both are owner rules. Not a defect; recorded only so the matrix keeps the behaviour. No action.

(No Critical finding. No sales-data read without a scope check was found among the routes opened; see section 6.)
- **19 November 2026 — Verified as described; not a defect.** Both halves are owner rules: the language is remembered per browser (`production-planning-workspace.tsx:372-420`; `.claude/rules/production-planning.md:34`), and a committed plan's title is always stored in Arabic (`src/lib/production-planning/service.ts:2603`; the same rules file, line 62). Kept as a preservation note so no one “fixes” it.

### Phoenix CRM and field analytics — `modules/crm-field.md`

#### F-CRM-001 — The retired vendor's sync, parity and scraper layer is still in the code and on two screens

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

**Files:** `src/lib/crm/tables.ts:12-49`; `src/lib/crm/phoenix-vendor-leftovers.ts:144`; `src/lib/crm/plan-board.ts:747`; `src/lib/crm/reads.ts:231,2537`; `src/lib/direct-orders/venue-contact-options.ts:275`; `src/components/crm/crm-sync-status-panel.tsx`; `app/(admin)/admin/crm/page.tsx`; `app/employee-portals/crm/page.tsx`.
**Description:** since 6 November the vendor is retired and the read side left it on 7 November, but the code still carries its whole layer. Legacy and now only archive: sync-run, parity, deletion and scraper tables, the sync status panel on two pages, the `CRM_SYNC_RUNS_TABLE` reader in `admin.ts:32`, the system-audit detector that now only fires if "something is still pulling" (`sync-runs.ts:40-42,175`), the Team tab's old-app leftover count (`phoenix-vendor-leftovers.ts`). Raw vendor-table readers that go around the doors: `plan-board.ts:747` (`ireports360_plan_entries`, documented on purpose because the door anti-joins started teams), `reads.ts:231` and `:2537` (departed-agent ids and identity pairs from `ireports360_visits`), and `venue-contact-options.ts:275`, which falls back to the vendor contact mirror when the master read fails with a missing schema, a branch that cannot fire on production. Everything else that serves live reads through the unified doors.
**Impact:** extra read paths a future change must keep correct, and a retired feed that still looks live on the CRM page. **Fix:** write a retirement inventory (keep the archive reads, delete dead fallbacks, hide the sync panel behind the retired flag). **Side effects:** the departed-agent and identity readers feed deductions; change only with their tests. **Complexity:** Medium. **Acceptance:** no `from(CRM_*_TABLE)` outside an explicit allow-list file; sync panel absent after retirement. **Tests:** guardrail test listing the allowed raw readers.

#### F-CRM-002 — The visits report and export page the unified visits view with a range and an exact count, against the module's own rule

**Priority** P2 · **Severity** Medium · **Class** Performance · **Confidence** LIKELY · **Complexity** Medium · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

**Files:** `src/lib/crm/reads.ts:1930-1940, 2124, 1987`.
**Description:** the Visits report and a paged visit reader page `crm_visits_unified` with `.range()` and `count: "exact"`, ordered by four columns, and the export takes up to 20,000 rows the same way (`MAX_EXPORT_ROWS`, line 1650). The module's own rule says an ordered read of a door cannot stop early, so it must be keyset or day by day, "never `.range()`" (`crm-unified-doors.md`; `reads.ts:1188` itself says the scans switched off `.range()`).
**Evidence:** the three call sites above. **Root cause:** report predates the rule. **Impact:** the report build sorts the whole window and counts it at every page. **Fix:** keyset the report; count from the day-by-day scan. **Complexity:** Medium. **Confirm:** `explain analyze` of the report on production for a month window. **Tests:** a page-boundary test with equal `visit_date_time`.

#### F-CRM-003 — The locked call-rate targets (AM 2, PM 10) are written as three separate literals

**Priority** P3 · **Severity** Low · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

**Files:** `src/lib/crm/call-rate.ts:114,116`; `src/lib/phoenix-crm/types.ts:163-164`; `src/lib/phoenix-crm/server/settings.ts:100-105`; `src/lib/crm/phoenix-kpi-rules.ts:540-541`.
**Description:** the locked call-rate targets (AM 2, PM 10) are written as separate literals in `call-rate.ts` and in `PHOENIX_CRM_DEFAULT_SETTINGS`, and the KPI rules may take a third value from `standards.AM.callRatePerDay`. `settings.ts` reads the target from the second literal and says it "cannot drift", but nothing visible ties the two together. The locked rule itself is not in question. **Fix:** one exported constant. **Complexity:** Low. **Tests:** assert equality, or import one from the other.

#### F-CRM-004 — CRM files of 2,100 to 4,800 lines; the visit save alone is about 556 lines

**Priority** P2 · **Severity** Medium · **Class** Code quality · **Confidence** VERIFIED · **Complexity** High · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

**Files and sizes:** `weekly-planning/service.ts` 4,799; `components/crm/kpis-board-view.tsx` 4,152; `phoenix-crm/server/list.ts` 3,859; `double-visit-analytics/service.ts` 3,497; `crm/reads.ts` 2,785; `crm/master.ts` 2,563; `manager-plan-board.tsx` 2,424; `reports-tab.tsx` 2,388; `server/notifications.ts` 2,328; `list-screens.tsx` 2,304; `reps-list-tables.tsx` 2,286; `server/visits.ts` 2,100. `saveVisit` alone runs `visits.ts:1544` to the end of the file, about 556 lines doing validation, location, duplicates, caps, the save, evidence, notices, visit asks and double-visit requests.
**Impact:** review and regression risk on the most sensitive path (the rep's visit); a defect hides in a function nobody can hold in view. **Fix:** split `saveVisit` into gate, write and after-save steps with the same behaviour pinned first. **Complexity:** High. **Tests:** existing visit tests plus a step-order test.

#### F-CRM-005 — The offline visit queue has no service worker, a two-hour cap and no queue for managers or place validations

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** LIKELY · **Complexity** Medium · **Session** S13 — Phone-width (web) experience · **Status** Queued · no change seen on main

**Files:** `src/components/phoenix-crm/visit-outbox-engine.ts:1-20,92`; `src/lib/phoenix-crm/visit-resend-rules.ts:21-32`; `visit-log-form.tsx:755-758`.
**Description:** the offline queue is sound (client visit id, status read before send, resend only after the id is not on file, `already_saved` and `landed_late` outcomes). Limits to note: there is deliberately no service worker, so a visit sends only while a Phoenix page is open; entries older than 7,200 seconds become "Not sent in time" and the rep must log again; at most 40 entries; the queue exists only for a rep with the switch on (`visitQueueOwnerHrId` is null for a manager, a test login or switch off), so a manager's own visit, a place validation and a day interview that fail offline have no queue. The photo must already be uploaded before the visit body can queue. **Impact:** a rep out of signal for over two hours, or a manager in the field, can lose the entry. **Confirm:** whether the two-hour cap is a ruling (it sits beside the 02:00 day rule) and how a validation capture behaves offline. **Complexity:** Medium.

#### F-CRM-006 — The older CRM week read builds large in-lists per request

**Priority** P2 · **Severity** Medium · **Class** Performance · **Confidence** LIKELY · **Complexity** Low · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

**Files:** `src/lib/crm/plan-board.ts:741-753`.
**Description:** the old-CRM week read builds `.or(...)` of one `ilike` clause per hr id over the raw plan mirror, chunk by chunk. `ilike` without a wildcard defeats a plain btree on `agent_hr_id`. Serves only a manager's old-CRM weeks, which is archive after 6 November. **Fix:** upper-case key column or `in()` on the canonical ids. **Confirm:** index list of `ireports360_plan_entries` and `explain`.

#### F-CRM-007 — Three error shapes inside one cluster

**Priority** P3 · **Severity** Low · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Low · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

**Files:** `app/api/coaching/_lib/route-utils.ts:31-60`; `app/api/coaching/reports/route.ts`; `src/lib/phoenix-crm/server/http.ts:18-43`.
**Description:** three error shapes in one cluster: `phoenixCrmFailure` (`{error, message, success:false}` with 401 `signed_out`, 429 `rate_limited`), coaching's `CoachingApiError` / `jsonError`, and per-route shapes in `weekly-plans`. The coaching routes do not call `assertSameOriginMutation`; the proxy blocks cross-site mutations globally (`proxy.ts:364`), so this is defence in depth only. Authorisation on every coaching route is present (`requireCoachingPermission` / `requireCoachingManagementPermission`). **Fix:** one failure helper for the cluster. **Complexity:** Low.

#### F-CRM-008 — Two plan stores run side by side and eight or more modules read them

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S06 — Sales truth and data consistency · **Status** Its recommendation worked on (REC-007 #394) · not re-checked

**Files:** `src/lib/weekly-planning/*`, `src/lib/phoenix-crm/server/manager-plan-readers.ts`, `manager-plan-queue.ts`, `src/lib/daily-deductions/no-weekly-plan(-select).ts`, `src/lib/employee-360/team-plan-compliance.ts`, `src/lib/approvals-hub/service.ts`.
**Description:** two plan stores run side by side. The rep's week and month live in `phoenix_crm_plans`; DM, NSM and other staff plans live in `employee_plan_headers` (older Plans tab) and Phoenix CRM's manager plans read and write the same headers. Eight or more modules read one or both (deduction for no weekly plan, team compliance, approvals hub, private calendar). The week-key convention is shared via `buildWeekKey` (rule note), and approver flows are re-implemented in `weekly-planning/workflow.ts` and the manager-plan service. **Impact:** a status or deadline rule fixed in one store silently differs in the other. **Fix:** one plan-status vocabulary module consumed by both; contract test that both deduction readers agree on a sample week. **Complexity:** High.

#### F-CRM-009 — Database writes awaited one at a time inside loops

**Priority** P3 · **Severity** Low · **Class** Performance · **Confidence** VERIFIED · **Complexity** Low · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

**Files:** `place-move.ts:235-244`, `manager-plan-conversation.ts:79-80`, `notifications.ts:2308-2309`, `place-match-groups.ts:275-277`, `behaviour.ts:378-379`.
**Description:** awaits inside `for` loops: one restamp per seated customer, one notice per recipient, one delete per place pair on "forget". Sizes are small (people in a building, recipients of a plan), so the cost is latency, not load. The bulk settle on the integrity board is one `.update()` per row on purpose (rule). **Fix:** `Promise.all` in chunks or one `in()` delete. **Complexity:** Low.

#### F-CRM-010 — The visit-counting door leans on five cache tables, each with its own rebuild

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** LIKELY · **Complexity** Low · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

**Files:** `supabase/migrations/` (18 files containing `create or replace view crm_visits_unified`; latest `20261024005000_crm_visits_unified_one_scan.sql`); doors rule list of five cache tables with `_calc()` bodies.
**Description:** the counting door was rewritten 18 times and now leans on five cache tables (entry days, contact truth, person by hr key, departed-agent ids, plus statistics on `phoenix_crm_team_starts`) each with a rebuild, touch and reconcile. The reasoning is documented, but the live definition cannot be read from one migration. **Confirm:** `pg_get_viewdef` on production against the last migration. **Fix:** a current-state SQL snapshot kept in `docs/`. **Complexity:** Low.

#### F-CRM-011 — A file header describes a data source the file no longer uses

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** Queued · no change seen on main

**Files:** `src/lib/field-workforce-compliance/ireports360-source.ts:1-12`.
**Description:** the header says the matrix is sourced from the `ireports360_visits` mirror "kept in sync by visits-report's cron"; the file in fact imports `scanVisitsForRangeCreditingPartners` and `loadPhoenixWorkEvidenceDays`, i.e. the unified door and Phoenix evidence. File name and comment mislead. **Fix:** rename and rewrite the header. **Complexity:** Low.

#### F-CRM-012 — The whole Phoenix CRM screen folder is client code sent to a phone browser

**Priority** P2 · **Severity** Medium · **Class** Performance · **Confidence** LIKELY · **Complexity** Medium · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

**Files:** `src/components/phoenix-crm/` (111 files, 104 `"use client"`), `visit-log-form.tsx` 1,452, `plan-board.tsx` 1,749.
**Description:** the whole Phoenix CRM component folder is client code; the rep's screens (form, plan, list) are large client modules sent to a phone browser. The outbox engine is already lazy-loaded (`visit-outbox-runner.tsx`), which shows the intent. **Confirm:** a production build's per-route first-load size for `/employee-portals/phoenix-crm` and `/field-crm`. **Fix:** split manager-only tabs out of the rep's bundle. **Complexity:** Medium.

#### F-CRM-013 — Two flat folders of more than 150 files each

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

**Files:** `src/lib/phoenix-crm/` (159 top-level files, 158 in `server/`).
**Description:** two flat folders of 150+ files each; related files (`signboard-*`, `plan-*`, `place-*`, `manager-plan-*`) are only discoverable by name prefix. **Fix:** subfolders by sub-module with barrel-free imports. **Complexity:** Medium.

#### F-CRM-014 — Families of one-verb handlers that share one body shape

**Priority** P3 · **Severity** Low · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

**Files:** `app/api/phoenix-crm/list/` (25 handlers), `manager-plans/` (20), `validation-reviews/` (8).
**Description:** families of one-verb handlers that share a body shape: `list/requests/{answer,withdraw,return,decide}`, `validation-reviews/{approve,refuse,restore,same-place,same-customer,shared-place,shared-place/restore}`, `list/curate/{drop,move}`, `manager-plans/customers/*` (10). Each repeats the CSRF, permission, viewer and failure boilerplate (six lines). One `decide` route taking an action would halve them; they are however each separately permission-tested today. **Complexity:** Medium. No behaviour change recommended unless the boilerplate is moved into a shared wrapper.

#### F-CRM-015 — A photo upload route with no caller in the web application

**Priority** P3 · **Severity** Low · **Class** Integration · **Confidence** REFUTED (19 Nov) · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Not a defect · re-checked 19 Nov

**Files:** `app/api/phoenix-crm/photos/upload/route.ts`; `src/lib/security/access-registry.ts`.
**Description:** a base64 photo upload route is registered but no browser caller exists in `src/`. It is size-capped (`photos.ts:162`) and gated like the slot route. Confirm which client calls it; remove if none. **Complexity:** Low.
- **19 November 2026 — Refuted: not an orphan.** The route's header (`app/api/phoenix-crm/photos/upload/route.ts:13-18`) names its client, which lives outside the web application and outside this audit's scope. The route is registered (`access-registry.ts:1292`), covered by the boundary test (`tests/phoenix-crm-boundary.test.ts:447`), size-capped and behind the same slot check. The “remove if no caller” fix does not apply.

#### F-CRM-016 — The Early Birds decision is authorised by district scope only, so a Medical Rep and read-only managers can decide a district's pick

**Priority** P2 · **Severity** Medium · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** New finding · found 19 Nov · **Found** 19 November 2026 (continuation, section 6)

**Files:** `app/api/approvals/early-bird/[id]/decision/route.ts:16-49`; `src/lib/early-birds/decisions.ts:259-315`; `src/lib/early-birds/permissions.ts:33-44, 193-202, 261-276`; `src/lib/auth/permissions.ts:1120, 1522`; `src/lib/security/access-registry.ts:1354`.
**Description:** the registry declares `early_birds:approve`, which only Super Admin and District Manager hold, but neither the route nor `decideEarlyBirdsCandidate` asserts it. The service accepts anyone whose Early Birds scope contains the district: the eight company-wide roles for every district, a Medical Rep for their own manager's district, and NSMs and RMs for their line or subtree. A Medical Rep can approve or reject the recommendation in the district they compete in, which may name them. The database function records the actor's role and refuses no one. A Regional Manager acting for a district under him is intended (the five-day escalation), so the fix is not the bare permission.
**Fix:** allow Super Admin, the district's own manager and a manager whose subtree holds the district. Refuse Medical Reps, the read-only company-wide roles, and any decision whose candidate is the person deciding. Correct the registry entry.
**Acceptance:** a Medical Rep and a Marketing Manager get 403 with no row written; the District Manager and a Regional Manager over the district get 200.
**Answered by:** REC-057.

### Marketing, orders and pharmacovigilance — `modules/marketing-orders.md`

#### F-MKT-001 — The Report It submit route checks sign-in only, not the report permission

**Priority** P1 · **Severity** Medium · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Fixed (#313) · re-checked 19 Nov



#### F-MKT-002 — Reading a patient safety report is not logged — the audit table has no reader or writer

**Priority** P1 · **Severity** High · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Fixed (#313) · re-checked 19 Nov



#### F-MKT-003 — The Report It list takes an uncapped page size and selects every column

**Priority** P2 · **Severity** Medium · **Class** Security / Performance · **Confidence** VERIFIED · **Complexity** Low · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main



#### F-MKT-004 — A submitted safety report never changes status and notifies nobody

**Priority** P2 · **Severity** Medium · **Class** Functional · **Confidence** LIKELY · **Complexity** Medium · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-033 #360, REC-033 #356) · not re-checked



#### F-MKT-005 — Recording a direct-order collection reads, computes and writes the remainder with no lock or version check

**Priority** P1 · **Severity** Medium · **Class** Database · **Confidence** VERIFIED · **Complexity** Medium · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Fixed (#333) · re-checked 19 Nov



#### F-MKT-006 — A marketing decision checks the status in application code before the write

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** LIKELY · **Complexity** Low · **Session** S02 — Money integrity — payroll, deductions, disputes, collections · **Status** Worked on (#333) · not re-checked



#### F-MKT-007 — Three state machines — the workflow registry guards only four marketing actions

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-005 #360, REC-005 #356) · not re-checked



#### F-MKT-008 — Two service files of 10,785 and 9,200 lines hold the marketing and direct-order workflows

**Priority** P1 · **Severity** High · **Class** Code quality · **Confidence** VERIFIED · **Complexity** High · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Still holds · re-checked 19 Nov



#### F-MKT-009 — The per-person read-all grant for safety reports is handed out by hand in SQL, with no screen and no audit row

**Priority** P2 · **Severity** Medium · **Class** Security · **Confidence** VERIFIED · **Complexity** Medium · **Session** S01 — Security and authorization hardening · **Status** Fixed (#313) · re-checked 19 Nov



#### F-MKT-010 — The ROI refresh route hard-codes two role names instead of a permission

**Priority** P3 · **Severity** Low · **Class** Architecture / Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-057 #320) · not re-checked



#### F-MKT-011 — A pharmacy code is resolved once at capture and never again

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** LIKELY · **Complexity** Medium · **Session** S06 — Sales truth and data consistency · **Status** Worked on (#405) · not re-checked



#### F-MKT-012 — Share-link tokens are stored in clear; only the passcode is hashed

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** LIKELY · **Complexity** Medium · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked



#### F-MKT-013 — Two live-sheet scripts are kept as documentation — the deployed copy was not compared

**Priority** P3 · **Severity** Low · **Class** Reliability · **Confidence** UNVERIFIED · **Complexity** — · **Session** S14 — Operations, observability and housekeeping · **Status** Still unverified · re-checked 19 Nov
- **19 November 2026 — Still unverified.** Both sheet links are live (each read within the 10 minutes before 01:10 Cairo), but neither script sends its version, so Phoenix cannot tell which copy is deployed. Only the owner of the two Google Sheets can settle it: compare Extensions → Apps Script with `docs/marketing-request-live-sheet.gs` and `docs/direct-orders-live-sheet.gs` (both last changed on 31 October), and read the editor list under Share.

#### F-MKT-014 — Whether every ROI page shows the age of its data was not confirmed

**Priority** P3 · **Severity** Low · **Class** UX · **Confidence** REFUTED (19 Nov) · **Complexity** — · **Session** S09 — Interface standardization · **Status** Not a defect · re-checked 19 Nov
- **19 November 2026 — Refuted.** Each page states how far its data reaches: the tracker (“Validated sales through” a month, `marketing-roi-live-tracker.tsx:1033-1034`), coverage (“Sales data current through” a month, `marketing-coverage-report-workspace.tsx:771-800`) and the scorecard (loaded to a month, read as of a Cairo time, `marketing-manager-scorecard.tsx:185-187`). The hourly ROI rebuild ran 168 of 168 times in the last 7 days. One small gap remains: no page shows the rebuild time, so a stopped rebuild would not show on screen.

#### F-MKT-015 — The direct-order and Report It forms are very large single screens filled on a phone — not measured

**Priority** P3 · **Severity** Low · **Class** UX · **Confidence** LIKELY · **Complexity** — · **Session** S13 — Phone-width (web) experience · **Status** Queued · no change seen on main



#### F-MKT-016 — All 97 marketing and direct-order mutation routes leave authorization to the service function

**Priority** P3 · **Severity** Low · **Class** Architecture · **Confidence** VERIFIED · **Complexity** — · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main



### Communication, mailboxes and devices — `modules/communication-devices.md`

#### F-COM-001 — Approval-path emails for leave, offers, CEO approvals and interview invitations are sent directly, outside the outbox

**Priority** P1 · **Severity** High · **Class** Reliability · **Confidence** LIKELY · **Complexity** Medium · **Session** S04 — Notification and communication reliability · **Status** Partly fixed (#353) · re-checked 19 Nov

- Files: `src/lib/vacation/email.ts:172,238,321,398,463`; `src/lib/vacation/service.ts:2361-2385`; `src/lib/offers/send.ts:325,408`; `src/lib/marketing-requests/ceo-approvals-email-service.ts:9`; `src/lib/recruitment/interview-invitations.ts`; `src/lib/recruitment/inbound/website-apply-confirmation-email.ts`.
- Description: these approval-path emails call `sendPhoenixEmail` / `sendTemplatedEmail` directly, not `createSystemNotification`. They never enter `notification_outbox`, so there is no queue row, no retry schedule and no dead-letter. An ambiguous provider answer raises `RetryableEmailError`, which no outbox row then retries.
- Evidence: vacation submit email is sent in a `.then/.catch` where the catch only inserts a `notification_failed` vacation event (`service.ts:2361-2385`). `email-providers.ts:508-511` states "The outbox retries this same provider" for the queued path only.
- Root cause: two generations of sender; the vacation, offer and CEO-approval paths predate or sidestep the outbox.
- Business impact: a Resend outage during a leave submission means the manager is never emailed and nothing re-sends; in-app and Telegram still fire so the loss is partial.
- Fix: route these through the outbox (an enqueue-then-process helper) or wrap `sendPhoenixEmail` in an enqueue-on-retryable-error adapter.
- Side effects: duplicate sends if idempotency keys differ between the two paths; keep the existing `idempotencyKey` values.
- Complexity: Medium. Acceptance: a simulated provider 503 on a leave submission leaves a pending outbox row that sends on the next drain. Tests: provider-down test per direct sender.
- Confirm: read `sendTemplatedEmail` retry handling in `email-templates/service.ts` and the notification_failed handling.

#### F-COM-002 — There is no registry of notice types — 201 literal event types and 111 policy keys are spread across the code

**Priority** P1 · **Severity** High · **Class** Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S04 — Notification and communication reliability · **Status** Partly fixed (#357) · re-checked 19 Nov

- Files: `src/lib/notifications/recipients.ts:33-76`; `src/lib/notifications/policy.ts:92-200` (111 keys); `src/lib/notifications/system.ts:54-60`.
- Description: there is no registry of notice types. `eventType` and `category` are free strings across about 200 literal call sites plus constants. The bell shows an event only if its category is on `PERSONAL_BELL_CATEGORIES`, a hand-maintained list whose own comment reads "Any new category added … must land here too, or it goes nowhere". A missing policy row silently falls to `defaultPolicy` (Telegram off, email on). Both failure modes already caused real incidents (Market Awareness 3 weeks without Telegram, `policy.ts:131-137`; 215 un-renderable in-app rows, `docs/notification-bell-reconciliation.md`).
- Impact: a new notice can be recorded `sent` and reach nobody; only the 04:40 reconciliation catches it, after the fact.
- Fix: one typed registry (module, event, category, channels, recipient rule, template key) that both the sender and a compile-time test read; refuse an unregistered `eventType` in non-production.
- Complexity: High. Acceptance: a test enumerates every `createSystemNotification` call and fails on an unregistered event or a category not on the bell list. Tests: registry-completeness, bell-renderability.

#### F-COM-003 — The step that removes a leaver's mail app passwords cannot run — its controls were never calibrated

**Priority** P0 · **Severity** High · **Class** Security · **Confidence** VERIFIED · **Complexity** Medium · **Session** S01 — Security and authorization hardening · **Status** Fixed (#335) · re-checked 19 Nov

- Files: `src/lib/mailbox-offboarding/robot/clear-app-passwords.ts:58-90` (`APP_PASSWORD_CLEAR_CALIBRATED = false`, four `__UNCALIBRATED__` selectors); `src/lib/mailbox-offboarding/robot/turbify-console.ts:109`.
- Description: the step that removes a leaver's app passwords cannot run: its controls were never observed. The register already knows the state (`isHalfRevoked`) and the daily sweep alarms on it, but nothing can close it automatically.
- Business impact: a leaver whose password was reset can keep syncing company mail on a phone or Outlook through a surviving app password until a person clears it by hand in the console. This is the risk `turbify.md` names ("an app password survives a later password change").
- Fix: calibrate with the diagnostic route that already exists (`app/api/new-hire-mailboxes/app-password-controls`) and the rehearsal card, or make the manual step a tracked, escalating task with an owner and due date.
- Side effects: pressing a removal control in a live mailbox; calibration needs a test mailbox. Complexity: Medium. Acceptance: a leaver task closes only when the app-password list is read empty. Tests: driver test with a captured page fixture.

#### F-COM-004 — Any signed-in account can message any employee with company email, with no permission check and no rate limit

**Priority** P1 · **Severity** Medium · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Fixed (#316) · re-checked 19 Nov

- Files: `app/api/messages/route.ts:40-56`; `src/lib/internal-messages/service.ts:523-600`.
- Description: any signed-in account, any role, can message any employee and tick "send email". The handler has CSRF and session checks but no permission and no rate limit; there is no cap on messages per sender per minute or on email-bearing ones. The email carries the first 500 characters of the sender's text from the company sender address.
- Impact: an internal user (or a hijacked session) can spam colleagues or the CEO with company-branded mail, and each message also creates a bell notice and a push.
- Fix: per-sender rate limit (as the composers have), a daily cap on email-bearing messages, and consider restricting the email option to roles with a business need.
- Complexity: Low. Acceptance: the 11th message in a minute answers 429. Tests: rate-limit route test.

#### F-COM-005 — No retention or purge rule was found for tablet screen recordings

**Priority** P2 · **Severity** Medium · **Class** Security · **Confidence** LIKELY · **Complexity** Medium · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-059 #321) · not re-checked

- Files: `src/lib/devices/headwind/recordings.ts:60-62,513-517`; `supabase/migrations/20261022170000_tablet_screen_recordings.sql`; `src/lib/devices/headwind/locations.ts`.
- Description: screen recordings of company tablets are kept in a private bucket with no purge or retention rule that was found (no cron, no deletion function; the `expired` status only means an unused upload slot). Location history is read live from Headwind with no Phoenix-side retention note. A screen capture can show personal messages if a rep uses the tablet personally.
- Impact: indefinite storage of images of employees' screens; exposure on a bucket or Super Admin account compromise.
- Fix: a retention period (for example 30 or 90 days) with a Storage-API purge job (the migration says rows in `storage.objects` cannot be deleted by SQL), and a visible notice policy for tablet users.
- Complexity: Medium. Confirm: grep the live bucket for objects older than a chosen age. Acceptance: no recording older than the period remains. Tests: purge job test.

#### F-COM-006 — The recording upload buffers up to 256 MB in memory, twice, with no concurrency limit

**Priority** P2 · **Severity** Medium · **Class** Performance · **Confidence** LIKELY · **Complexity** Medium · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

- Files: `app/api/devices/recordings/upload/route.ts:70-92`.
- Description: `request.formData()` buffers the whole body (up to 256 MB plus 64 KB, `recordings.ts:62,71`) and `file.arrayBuffer()` then makes a second copy before `new Uint8Array`. The door is rate-limited per address and length-capped, but not concurrency-limited.
- Impact: a few concurrent legitimate uploads can pass 1 GB of heap on a small Railway instance and restart the web process for everyone.
- Fix: stream the file to storage or use a signed upload URL for the tablet; cap concurrent uploads.
- Complexity: Medium. Confirm: container memory limit and two simultaneous 200 MB uploads in staging.

#### F-COM-007 — One mailbox route runs five robot jobs in series inside a single request

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** VERIFIED (19 Nov) · **Complexity** Medium · **Session** S04 — Notification and communication reliability · **Status** Partly fixed (#317, #354) · re-checked 19 Nov

- Files: `app/api/cron/mailbox-offboarding-sweep/route.ts:17,70-82`; `src/lib/new-hire-mailbox/robot/turbify-joiner.ts:1113-1117`.
- Description: one GET runs the departed-access sweep, personal mailbox purge, the sweep, the revocation robot and the joiner robot serially, each potentially a headless-Chromium sign-in to a vendor console, under `maxDuration = 60` and an external scheduler. Chromium runs inside the web container (`--no-sandbox`, system Chromium from the Dockerfile).
- Impact: a slow console login can make the cron time out or hold a web worker; robots are off by default today, so the risk is latent until they are enabled.
- Confirm: cron-job.org timeout for job 8350624 and real robot durations; consider a worker-only route (the process route already uses `refuseOnPageServer`).
- Fix: move robot passes to a worker service and keep the cron to the cheap sweeps. Complexity: Medium.
- **19 November 2026 — Partly fixed (#317, #354, REC-049).** The sweep now answers at once and finishes after the response (`app/api/cron/mailbox-offboarding-sweep/route.ts:79`), which cures the scheduler's 30-second cut-off. When the robot-service address is set, the two robot passes move to the robot service (`:93`); its heartbeat last succeeded 16.9 hours before the read, with no failure. Not read: whether the website has that address set and whether the robot switches are on, which is on Railway's variables screen. Severity on re-check: Low.

#### F-COM-008 — The daily notification route runs more than 22 jobs in one request with no step budget

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** LIKELY · **Complexity** Medium · **Session** S04 — Notification and communication reliability · **Status** Its recommendation worked on (REC-049 #359) · not re-checked

- Files: `app/api/notifications/daily/route.ts:1-60` (imports of 22+ jobs), `maxDuration = 300`.
- Description: one HTTP request runs every daily job in order with no step budget (unlike the drain, which uses `step-runner.ts` with a 240 s global budget). A slow early job starves the later ones (digests, held-notice expiry, closing-report check) and a platform timeout loses the run summary. Failures are individually caught and labelled, which is good.
- Fix: reuse `createStepBudget`/`runStep`, or split into three crons by theme. Complexity: Medium. Confirm: read the tail of the route for any time guard.

#### F-COM-009 — Nine communication files over 1,000 lines mix queueing, rendering, policy and special cases

**Priority** P2 · **Severity** Medium · **Class** Code quality · **Confidence** VERIFIED · **Complexity** High · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- Files and sizes: `notifications/email.ts` 2,877; `notifications/system.ts` 2,698; `email-templates/service.ts` 2,961; `components/admin/sato-email-composer.tsx` 1,770; `components/devices/device-register-workspace.tsx` 2,042; `new-hire-mailbox/robot/turbify-joiner.ts` 1,936; `email-template-manager.tsx` 1,255; `headwind/configurations.ts` 1,183; `personal-mailbox-panel.tsx` 1,091.
- Description: nine files over 1,000 lines hold queueing, rendering, policy, identity guards, payslip and probation special cases in `email.ts`. Special cases for specific notification types (probation audit, payslip guard, password-reset code shape tests, attendance digest line breaks) live inside the generic sender.
- Fix: split `email.ts` into enqueue, drain, retention, identity guard and per-type renderers. Complexity: High. Acceptance: no behavioural change, existing tests green.

#### F-COM-010 — Outbound WhatsApp is outside the notification ledger

**Priority** P2 · **Severity** Medium · **Class** Integration · **Confidence** VERIFIED · **Complexity** High · **Session** S04 — Notification and communication reliability · **Status** Its recommendation worked on (REC-048 #357, REC-048 #353) · not re-checked

- Files: `src/lib/approvals/urgent-whatsapp.ts`, `src/lib/auth/password-setup-whatsapp.ts`, `src/lib/phoenix-crm/forecast-whatsapp.ts`, `src/lib/dispute-center/digest.ts`, `src/lib/whatsapp-inbox/send.ts`; channel type at `notifications/system.ts:54`.
- Description: `SystemNotificationChannel` is `in_app | email | telegram | push`. WhatsApp outbound is five or more separate senders, outside the policy table, the delivery ledger, the retry queues and the drain-health invariant. Each rolls its own idempotency and failure handling.
- Impact: a failed WhatsApp reminder is invisible to the notification reconciliation and cannot be retried by the drain.
- Fix: add `whatsapp` as a first-class channel with a delivery row and retry. Complexity: High.

#### F-COM-011 — At least six separate comment and thread stores, each with its own tables and unread logic

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- Files: `src/lib/conversations/comments.ts:25` (module union of three), `src/lib/deductions/comments.ts`, recruitment candidate comments, `hr_reminders.comment`, private-calendar dispute messages, dispute-center messages, `internal_messages`.
- Description: at least six comment/thread stores with separate tables, notification helpers and unread logic; `conversations` unified only three. Each notifies through its own call (`conversations/notify.ts` for the three, bespoke elsewhere).
- Impact: inconsistent unread state and who-is-told rules between threads. Fix: extend `conversations` to the rest or document the intended split. Complexity: High.

#### F-COM-012 — The drain's overlap guard is per process, so two instances can both drain

**Priority** P3 · **Severity** Low · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S04 — Notification and communication reliability · **Status** Its recommendation worked on (REC-083 #355) · not re-checked

- File: `src/lib/notifications/scheduled-processing.ts:33-37`. The overlap guard is a module variable (per process), so two instances can both drain. The atomic `claimNotificationOutboxRow` (status in pending/failed, `email.ts:2132`) keeps this safe, but duplicate Telegram/push retries share the same pattern; verify their claims are atomic too. Fix: a database advisory lock if a second web instance is ever run. Complexity: Low.

#### F-COM-013 — Stale comments name a retired host and a retired email as current

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** Queued · no change seen on main

- Files: `app/api/notifications/process/route.ts` (comment "The Vercel cron (every ~30 min, see vercel.json)"; no `vercel.json` exists and Vercel is retired); `scheduled-processing.ts` comment says the day 30/60/75 probation emails were "Retired 2026-08-02" while `daily/route.ts` imports `processProbationMilestoneEmails`. Stale comments mislead readers on a notification path. Fix: correct them. Complexity: Low.

#### F-COM-014 — The Telegram webhook accepts unsigned posts in development while local development reads production data

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Worked on (#347) · not re-checked

- File: `app/api/integrations/telegram/webhook/route.ts:36-40`. With `NODE_ENV=development` and no secret the webhook accepts unsigned posts; `.env.local` points at production data. A local server is not public, so exposure needs an exposed dev tunnel. Fix: require the secret whenever the database is production. Complexity: Low.

#### F-COM-015 — The outbox keeps the full rendered-email input, including pay and probation figures, for 90 days after sending

**Priority** P3 · **Severity** Low · **Class** Database · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-059 #321) · not re-checked

- File: `email.ts:2460-2560`; baseline `notification_outbox`. The whole rendered-email input is stored as `payload` (names, HR ids, candidate emails, metrics) for 90 days after send; only credential emails are redacted early. Payroll and probation metrics ride in `metrics`. Fix: redact `metrics` and addresses at "sent" for sensitive types, or shorten retention. Complexity: Low to Medium.

#### F-COM-016 — An email that fails five times stops for good, with no re-queue action and no alert for a single approval email

**Priority** P2 · **Severity** Medium · **Class** Functional · **Confidence** LIKELY · **Complexity** Low · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-031 #374, REC-048 #357, REC-048 #353) · not re-checked

- Files: `email.ts:1593-1597`, `1181-1215`. After five attempts (about 5 h 20 min of back-off) a row is `failed` and never picked up again (`.lt("attempts", 5)`, `email.ts:2290-2300`); it is counted as `terminalFailed` on the email admin screen, but no re-queue action or alert for a single terminal failure of an approval email was found. The in-app and Telegram twins usually reach the person, so the loss is of the email only. Fix: a Super Admin "send again" on terminal rows and a daily terminal-failed digest to Telegram. Complexity: Low. Confirm: read `email-notification-center.tsx` for action buttons.

#### F-COM-017 — The Brevo webhook is protected by a shared bearer only — rotation and entropy not confirmed

**Priority** P3 · **Severity** Low · **Class** Integration · **Confidence** VERIFIED (19 Nov) · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Fixed (#349) · re-checked 19 Nov

- Description: delivery-event retention redacts `raw_event` and `recipients` at 90 days but keeps the row; Brevo webhook auth is a shared bearer (Brevo does not sign), so anyone with the bearer can inject suppression events. Needs confirmation that the bearer is high-entropy and rotated. Fix: rotate on schedule; verify event ids against the Brevo API for suppression-causing events. Complexity: Low.
- **19 November 2026 — Fixed for the risk that mattered (#349).** A bounce, block, spam report or unsubscribe now changes the bounce list only after Brevo's own event log confirms the address and the message (`src/lib/email/brevo-webhook-events.ts:263-318`), and the bearer is compared in constant time. A holder of the secret can still add false open, click or delivered rows, which is reporting noise only. The secret's length and last rotation were not read (secrets are out of bounds); the owner can see them on Railway's variables screen and Brevo's webhook screen. Severity on re-check: Information.

#### F-COM-018 — Large template editors, and a missing details placeholder silently drops the payload

**Priority** P3 · **Severity** Low · **Class** UX · **Confidence** VERIFIED (19 Nov) · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Partly fixed (#557) · re-checked 19 Nov

- Description: the template editor (1,255 lines) and body editor (1,137) are large single components; the rule "a body without `{{detailsTable}}` silently drops the payload while every layer reports delivered" is a content trap in an editor that does not appear to block it (the draft validator route exists: `email-templates/validate-draft`). Confirm in a browser that the editor refuses a save of a body missing required tokens. Complexity: Low.
- **19 November 2026 — Verified, with a live case.** Neither the template validator (`src/lib/email-templates/service.ts:1375-1444`) nor the save path checks that a body still carries a payload token. In production the stored resignation template, edited on 10 September 2026, uses only the employee's name, HR number and date, while its default carries the summary, the details table and the status. In the last 60 days 155 resignation emails were sent: all had summary text and 80 had detail rows, and none of it reached the email. Severity on re-check: Medium (the register keeps the audit's Low). Owner question: should the resignation email carry the update text, status and details again?
- **19 November 2026, 02:42 Cairo — Owner answered "Bring details back"; live template restored, editor guard in PR 557.** The production resignation template carries the update text, the details table and the status again (template history version 6; recipients unchanged). PR 557 (open, not merged at the time of writing) makes the editor refuse a body that drops the details table its own default carries, and shows the resignation status as words. Status: the live defect is closed in production; the guard lands with PR 557.
- **19 November 2026, 03:10 Cairo — PR 557 merged and live.** Merged at 02:50 Cairo; production has served it since 02:53 (revision `9b51c4666`), `main`'s own CI for the merge passed, and the app's error table shows no new error in its first 15 minutes. The editor now refuses a body that drops the details its template's default carries. Status: partly fixed — the large single-component editors, the record's other half, still hold.

#### F-COM-019 — Mailbox provisioning depends on a vendor console's page layout, with no API

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Medium · **Session** S04 — Notification and communication reliability · **Status** Its recommendation worked on (REC-075 #354) · not re-checked

- Files: `src/lib/turbify/locators.ts`, `mailbox-offboarding/robot/turbify-console.ts:92-109`, `new-hire-mailbox/robot/turbify-joiner.ts` (1,936 lines), `.claude/rules/turbify.md` (29 rules, most from live failures, for example a six-second sign-in wait failing on 12 November 2026).
- Description: the provisioning path depends on a vendor console's HTML text and layout, with no API. The rules file records repeated breakages (two login pages with no shared selector, search that is a substring match, text glued together, coordinate clicks that report success without clicking). A console redesign would stop provisioning and revocation, and the failure shows as a refused run, not as a notice. The mitigations are good (positive proof of sign-in, dry-run default, flags OFF by default, a damage flag armed before each click, Super Admin only), but the surface remains fragile.
- Fix: a nightly read-only canary that signs in and reads the Active mailboxes list and alerts on structural change; keep the manual path documented as the fallback. The owner-locked decision that Turbify cannot issue app passwords centrally and the owner is staying stands (see section 8).
- Complexity: Medium. Acceptance: a changed console produces an alert within a day.

#### F-COM-020 — The mailbox robots run a headless browser without its sandbox inside the web container

**Priority** P2 · **Severity** Medium · **Class** Security · **Confidence** VERIFIED · **Complexity** Medium · **Session** S04 — Notification and communication reliability · **Status** Its recommendation worked on (REC-075 #354) · not re-checked

- Files: `src/lib/new-hire-mailbox/robot/turbify-joiner.ts:1115`; `Dockerfile:121-142`. Headless Chromium is launched with `--no-sandbox --disable-setuid-sandbox` inside the same container as the web app that holds production database service keys, to open a vendor admin console that holds all mailbox credentials. A compromised page could reach the container. Only the vendor's own pages are visited, so risk is low-probability, high-impact. Fix: run robots in a separate worker container with minimal environment. Complexity: Medium.

#### F-COM-021 — A tablet wipe has no second-person confirmation — confirm dialog and audit row not verified

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

- Description: every tablet mutation (wipe, record, screen lock, enrolment) requires `company_devices:approve`, which in effect only Super Admin holds; there is no second-person confirmation for a wipe of a rep's tablet and the 504-means-maybe-acted rule is documented. Confirm there is a confirm dialog and audit row on `wipe` (not opened). Fix: typed confirmation and an audit row naming device and actor. Complexity: Low. (Status: UNVERIFIED for the UI part.)

#### F-COM-022 — Support-request attachments are stored as name, size and type only — the file itself is not uploaded on this route

**Priority** P3 · **Severity** Low · **Class** Functional · **Confidence** LIKELY · **Complexity** Low · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

- Files: `app/api/support/requests/route.ts:23-37`, `src/lib/support-requests/service.ts:394-400`. Attachments are normalised to name, size and type only; no file bytes are uploaded in this route, so a user attaching a screenshot loses it unless the UI uploads elsewhere. Confirm in the portal page whether a separate upload exists. Fix: upload to storage or hide the control. Complexity: Low.

#### F-COM-023 — Two identical mailbox gates, and a header comment that still names a removed role

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-052 #311) · not re-checked

- Description: two near-identical gates, `canUseSatoEmail` and `canUseCeoEmail`, both reduce to `canAccessSystemAdministratorWorkspace`; the header comments of `sato-email/access.ts` still say the HR Business Partner may use it while the code removed that on 2026-10-08. Fix: update the comment. Complexity: Low.

#### F-COM-024 — Modules raise approval notices in three different ways

**Priority** P2 · **Severity** Medium · **Class** Integration · **Confidence** VERIFIED · **Complexity** High · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-032 #380) · not re-checked

- Description: modules differ in how they raise approval notices (section 5). Outstation, offers, resignations and marketing events use the shared helper; vacation mixes the helper (in-app and Telegram) with a direct email; production planning and the CEO-approval announcement send direct. Events with no notice where a comparable workflow has one: see section 6 comparison table (expense approval decisions and probation approval steps are the least visible). Fix: one `notifyApproval(module, step, decision)` wrapper over the registry from F-COM-002. Complexity: High.

### Interface consistency — `modules/ux-consistency.md`

#### F-UXS-001 — No shared dialog primitive; about 60 hand-built overlays

**Priority** P1 · **Severity** High · **Class** UX / Architecture · **Confidence** VERIFIED · **Complexity** Medium · **Session** S09 — Interface standardization · **Status** Still holds · re-checked 19 Nov

Severity: High. Class: Architecture/UX. Confidence: VERIFIED (counts), UNVERIFIED (behaviour per dialog).
Files: `src/components/ui/use-dialog-a11y.ts`; `src/components/admin/ceo-hidden-note.tsx:47`; `src/components/layout/calculator-widget.tsx:368`; `src/components/layout/nav-tab-menu.tsx:95`; `src/components/employee-portal/employee-portal-layout.tsx:964`; `src/components/employees/employee-management.tsx` (5 `fixed inset-0`).
Description: `radix-ui` is imported only for `Slot`. Every modal is hand-built: 62 `*Modal/*Dialog/*Sheet/*Drawer` definitions, 59 files with `fixed inset-0`, 52 `role="dialog"` sites. The good a11y hook is used by 21 files; 8 files declare a dialog role without it, `aria-modal` or radix.
Evidence: counts above. Root cause: a hook exists but no component forces its use.
Business impact: inconsistent keyboard and screen-reader behaviour across screens (focus can escape; Escape may not close); every new modal is a fresh chance for a defect; square-edge exposure for portalled ones (ratchet 153).
Recommended fix: one `Dialog` shell in `ui/` that always applies `useDialogA11y`, then migrate the 8 gaps first.
Side effects: focus movement on open; scroll lock. Complexity: Medium. Acceptance: no `role="dialog"` outside the shell or a documented popover list. Tests: a ratchet like `tests/form-design-system.test.ts` counting `role="dialog"` outside `ui/`.

#### F-UXS-002 — Destructive confirmation is browser `window.confirm`; one real confirm dialog exists

**Priority** P1 · **Severity** Medium · **Class** Code quality / UX / Architecture · **Confidence** VERIFIED · **Complexity** Medium · **Session** S09 — Interface standardization · **Status** Still holds · re-checked 19 Nov

Severity: Medium. Class: UX. Confidence: VERIFIED.
Files: `src/components/payroll/payroll-dashboard.tsx:3446,3486,3529`; `src/components/hiring-pack/paper-editor.tsx:1104,1147,2326,2507,2582`; `src/components/offers/offer-composer.tsx` (5); `src/components/recruitment/recruitment-workspace.tsx` (5); contrast `src/components/admin/deductions-confirm-dialog.tsx`.
Description: 58 `window.confirm(` call sites in 39 files, plus 10 `alert(` sites in 3 files; 38 further files drive their own confirm state. The browser dialog is unstyled, cannot carry an amount or a name in the product's look, and is blocked in some embedded webviews.
Impact: payroll actions are confirmed by a native prompt. Fix: shared confirmation component from the deductions dialog. Complexity: Medium. Acceptance: zero `window.confirm`/`alert(` in `src/components`. Tests: ratchet counting both.

#### F-UXS-003 — Table layer fragmented; 157 files draw a raw `<table` with no shared shell

**Priority** P2 · **Severity** Medium · **Class** Code quality / UX / Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Medium. Class: Architecture/Code quality. Confidence: VERIFIED.
Files: `src/components/ui/sortable-table.tsx`; `src/components/admin/admin-design-system.tsx:383`; `src/components/employee-portal/portal-primitives.tsx:284`; `src/components/phoenix-crm/ui.tsx`; `src/components/resignations/resignations-ui.tsx`.
Description: five shells (Admin, Portal, Crm, Rg, none) plus 157 raw-table files; sorting shared in 20 files and rebuilt in 19; pagination shared in 6 and rebuilt in 22; search rebuilt in 96. No `ui/table`.
Impact: a change to column behaviour, empty state or phone fallback needs touching many files; fits-the-screen compliance is only as good as the ratchet (`table-structure-ratchet` baseline `noColgroup 69`).
Fix: one table shell fed by the current two shells. Complexity: High. Acceptance: ratchet baselines fall. Tests: extend `table-structure-ratchet.test.ts`.

#### F-UXS-004 — `zod` is a dependency nobody imports; validation is hand-rolled on both sides

**Priority** P2 · **Severity** Medium · **Class** Code quality / UX · **Confidence** VERIFIED · **Complexity** Medium · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

Severity: Medium. Class: Code quality. Confidence: VERIFIED.
Files: `package.json:196`; 103 of 1,256 API routes with manual body checks; 43 client files with `setError("Please …")`.
Description: no schema, no shared validation message, no client/server parity. Impact: server and client rules can drift, an unused dependency enlarges the install. Fix: adopt zod at API boundaries first, or remove it. Complexity: Medium-High. Tests: per-route invalid-body tests.

#### F-UXS-005 — Form accessibility wiring is thin

**Priority** P2 · **Severity** Medium · **Class** UX · **Confidence** VERIFIED · **Complexity** Medium · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Medium. Class: UX/Accessibility. Confidence: VERIFIED (counts), UNVERIFIED (per-field).
Files: `src/components/ui/form-tokens.ts` (`phxFieldMessageClassName`, `phxRequiredMarkClassName`); `src/components/ui/form-kit.tsx` (`FormField`, `FormError`).
Description: `aria-invalid` in 7 files, `aria-describedby` in 6, `aria-required` in 0, `aria-errormessage` in 0, against 461 files with raw controls; errors are visual text beside the field. `required` is used in 146 files.
Impact: screen-reader users are not told which field is wrong or required. Fix: wire `FormField` to set `id`, `aria-describedby`, `aria-invalid`, `aria-required` for its child. Complexity: Medium. Tests: DOM test over `FormField`.

#### F-UXS-006 — Unsaved-changes protection exists in 6 files

**Priority** P3 · **Severity** Low · **Class** UX · **Confidence** LIKELY · **Complexity** Medium · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Low. Class: UX. Confidence: LIKELY (confirm by editing then navigating away on a long wizard such as `/employee-portals/outstation`).
Description: `beforeunload` in 6 files; 49 files contain `<form` and many more are multi-step. Fix: shared guard in the wizard shell (`form-kit` `FormWizard`). Complexity: Medium.

#### F-UXS-007 — Page titles and breadcrumbs: metadata on 14 of 516 pages, no breadcrumbs

**Priority** P2 · **Severity** Medium · **Class** Code quality / UX · **Confidence** VERIFIED · **Complexity** Medium · **Session** S08 — Navigation restructuring · **Status** Queued · no change seen on main

Severity: Medium. Class: UX. Confidence: VERIFIED.
Files: `app/layout.tsx:70`; `src/components/layout/document-title-sync.tsx`; `src/lib/navigation/module-title.ts`.
Description: authenticated tab titles are set client-side after hydration; no breadcrumb component; back links ad hoc in 95 files. Impact: browser history, bookmarks and tab titles are generic until hydration; deep admin pages offer no trail. Fix: per-route `metadata` from `module-title.ts`; one breadcrumb or back component. Complexity: Medium. Tests: a test that every `page.tsx` resolves a title.

#### F-UXS-008 — No `not-found.tsx`

**Priority** P3 · **Severity** Low · **Class** Code quality / UX · **Confidence** VERIFIED · **Complexity** Low · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Low. Class: UX. Confidence: VERIFIED (no file under `app/`).
Impact: a mistyped link shows Next's default unbranded page. Fix: add `app/not-found.tsx` using `RouteErrorState`. Complexity: Low.

#### F-UXS-009 — Empty states hand-built per module

**Priority** P3 · **Severity** Low · **Class** Code quality / UX · **Confidence** VERIFIED · **Complexity** Low · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Low. Class: UX/Code quality. Confidence: VERIFIED.
Files: examples `src/components/crm/kpis-chrome.tsx` (`KpiEmptyState`), `src/components/resignations/resignations-ui.tsx` (`RgEmpty`), `src/components/phoenix-crm/ui.tsx` (`CrmEmpty`), `src/components/hr/talent-acquisition/panel.tsx` (`TaEmpty`), `src/components/recruitment/recruitment-premium.tsx` (`RecruitmentEmptyState`).
Description: 30+ local functions; 448 files with hand-typed "No … found" text; `PortalEmptyState` covers the portal only (120 files). Fix: shared `EmptyState`. Complexity: Low-Medium.

#### F-UXS-010 — Clickable non-interactive elements without keyboard support

**Priority** P2 · **Severity** Medium · **Class** Code quality / UX · **Confidence** VERIFIED · **Complexity** Low · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Medium. Class: UX/Accessibility. Confidence: VERIFIED (pattern), LIKELY (keyboard missing in each).
Files: `src/components/employees/employee-management.tsx` (5), `src/components/marketing-requests/marketing-coverage-report-workspace.tsx` (5), `src/components/sales/sos-dashboard-impl.tsx` (5), `src/components/action-center/action-center-hub.tsx` (4).
Description: 60 `div|span|li|td|tr onClick` sites in 34 files; 3 files also set `role`/`tabIndex` in the same tag. Fix: convert to `<button>` or add role, `tabIndex` and key handling. Complexity: Low per site. Tests: lint rule `jsx-a11y/click-events-have-key-events`.

#### F-UXS-011 — Type size and colour bypass the tokens at scale

**Priority** P2 · **Severity** Medium · **Class** Code quality / UX / Performance · **Confidence** VERIFIED · **Complexity** High · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Medium. Class: UX/Code quality. Confidence: VERIFIED.
Files: `src/components/recruitment` (485 `text-[Npx]`), `devices` (266), `offers/joining-form-page.tsx` (142 hex), `employee-portal/employee-portal-dashboard.tsx` (92 hex), `sales/weekly/weekly-dashboard-view-impl.tsx` (66 hex).
Description: 1,536 `text-[Npx]` across 34 distinct sizes (66 below 10 px, 782 at 10–11.5 px) while `text-phx-*` tokens exist (about 7,100 uses); 2,606 hex literals in 273 files; 1,576 arbitrary-hex classes in 201 files; 36,130 raw palette classes against 13,641 token classes. Part is owner-exempt (offers, identity card, payroll look). Impact: small type is hard to read on a phone and the look cannot be re-themed from tokens. Fix: map the common sizes to `text-phx-*`; migrate the non-exempt hex values. Complexity: High. Tests: ratchet on `text-[Npx]` under 11 px.

#### F-UXS-012 — Date/number formatting is ad hoc beside the shared helpers

**Priority** P2 · **Severity** Medium · **Class** Code quality / UX / Performance · **Confidence** VERIFIED · **Complexity** Medium · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Medium. Class: Code quality/UX. Confidence: VERIFIED (counts), LIKELY (zone effect).
Files: `src/lib/format/cairo-datetime.ts`, `src/lib/i18n/format.ts` (shared); 128 component files define their own `formatDate`/`formatMoney`/`formatNumber`; 555 `toLocale*String(` calls.
Description: two shared helper families plus per-file formatters; only 41 of 555 locale calls name a `timeZone`. The ratchet (`instant-format-timezone-ratchet`, baseline 7) covers unzoned `Intl` instants. Impact: the same figure can print differently on two screens (separators, rounding, zone). Fix: route through `src/lib/format`. Complexity: Medium. Tests: extend the ratchet to `toLocale*String` on dates.

#### F-UXS-013 — Heavy client components in the shell and workspaces

**Priority** P2 · **Severity** Medium · **Class** Code quality / UX / Performance · **Confidence** VERIFIED · **Complexity** High · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

Severity: Medium. Class: Performance/Code quality. Confidence: VERIFIED (sizes), UNVERIFIED (bundle effect).
Files: `src/components/recruitment/recruitment-workspace.tsx` (6,458 lines), `employees/employee-management.tsx` (4,788), `employee-portal/plans-workspace.tsx` (4,412), `employee-portal/marketing-validation-workspace.tsx` (4,315), `payroll/payroll-dashboard.tsx` (4,077); `@dnd-kit` in `layout/sidebar.tsx`.
Description: 868 of 1,054 component files are client components; 25 exceed 2,000 lines. Heavy libraries are mostly behind dynamic imports, but `@dnd-kit` is statically in the sidebar (every page). Fix: split by tab and lazy-load. Complexity: High. Tests: bundle-size budget in CI.

#### F-UXS-014 — Action wording varies

**Priority** P3 · **Severity** Low · **Class** Code quality / UX · **Confidence** VERIFIED · **Complexity** Low · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Low. Class: UX. Confidence: VERIFIED. Description: Remove 46 / Delete 25, Reject 33 / Decline 7, Save 89 / Submit 10 / Confirm 23, Back 87 / Go back 1. Fix: a label glossary in `form-kit`. Complexity: Low.

#### F-UXS-015 — Dark mode is latent infrastructure

**Priority** P3 · **Severity** Low · **Class** Code quality / UX · **Confidence** LIKELY · **Complexity** Medium · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Low. Class: Code quality. Confidence: LIKELY (no toggle found; UNVERIFIED in browser: open the topbar at desktop width).
Files: `src/styles/tokens.css:325`, `app/globals.css:246`, `src/components/layout/theme-provider.tsx`; `dark:` in 10 files.
Description: `.dark` tokens, provider and storage exist; a single caller of `setTheme(` (the offer designer). Impact: dead code or a half-feature; 36,130 raw palette classes have no dark counterpart. Fix: decide with the owner; remove or finish. Complexity: Medium.

#### F-UXS-016 — Phone width: 35 pages show no table or phone treatment in the code graph

**Priority** P2 · **Severity** Medium · **Class** Code quality / UX · **Confidence** UNVERIFIED · **Complexity** Medium · **Session** S13 — Phone-width (web) experience · **Status** Still unverified · 12 of 27 measured 19 Nov, all fit

Severity: Medium. Class: UX. Confidence: UNVERIFIED (graph heuristic; needs the `main` scroll measurement at 375 px).
Files/pages: 18 table pages with no phone layout evident (`/admin/approvals-hub`, `/attendance/holiday-calendar`, `/admin/finance-command-center`, `/admin/workflow-control`, `/admin/ceo-email`, `/admin/sato-email`, `/admin/email-templates`, `/admin/data-backup`, `/probation/cases/[caseId]`, `/employee-portals/approvals-hub`, …) and 17 with no evident treatment (list in G). Fix: measure first; add the card fallback where a table overflows. Complexity: Medium. Tests: `tests/table-structure-ratchet.test.ts` `noPhoneLayout` (baseline 19).
- **19 November 2026 — Still unverified.** It needs the 375-pixel measurement of each page's main area, which needs the browser pass. Of the ten named page folders, only the approvals hub changed since the audit (2 commits), and the ratchet still allows 19 pages with no phone layout (`tests/table-structure-ratchet.test.ts:27`).
- **19 November 2026, 01:45 to 02:05 Cairo — 12 of the 27 listed pages measured in production, and all 12 fit.** Opened as the Super Admin in the owner's Chrome at 1440 and 375 CSS pixels (continuation, section 14): the eight named admin table pages, `/admin/action-center` (it lands on the approvals hub) and the three sales dashboards. On every one the page does not scroll sideways, `main` is exactly the window's width (364 of 364 pixels at 375), nothing in the content scrolls sideways and nothing passes the right edge. The one sideways scroll found is in the admin menu drawer: 312 pixels of content in 308 on the approvals hub and Finance Command Center (`phoenix-admin-sidebar-scroll`), a 4-pixel scroll when the drawer is open. Not laid out at 375: `/probation/cases/[caseId]` (needs a case), `/employee-portals/approvals-hub` (and `/employee-portals/actions`, which goes to it), `/admin/field-crm` and `/admin/outstation/expense-command` — the last two have no `overflow-x-auto` and no fixed minimum width in their HTML — and the 10 "no evident treatment" pages the audit never named. Proposed severity: Low, since every page measured fits and the code-graph test over-reports. Confidence stays UNVERIFIED until the rest are measured.

#### F-UXS-017 — Overlapping primitives: badge, button, select, toast

**Priority** P2 · **Severity** Medium · **Class** Code quality / UX · **Confidence** VERIFIED · **Complexity** Medium · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Medium. Class: Code quality. Confidence: VERIFIED.
Description: 171 badge/chip/pill definitions and 97 hand-rolled badge spans versus `ui/badge` (68 files; its header documents the same drift); two button systems (`cva` and `phxButton*ClassName`); five select flavours; sonner plus inline banners plus `setNotice` state in 105 files. Fix: finish the badge migration the badge file describes; settle on one toast route. Complexity: Medium.

#### F-UXS-018 — Positive record — the locked look is mechanically pinned (no action queued)

**Priority** P3 · **Severity** Low · **Class** UX · **Confidence** VERIFIED · **Complexity** — · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

Severity: Low (information). Class: UX. Confidence: VERIFIED. Not a defect and no change proposed: radius tokens are 0 (`tokens.css:167-169`); sonner squared (`globals.css:1323`); `SELF_SKINNED_CAP = 0`; ratchets: fits-the-screen 205, no-ellipsis 140, table-structure `{69,19,19,21}`, square-edge portal 153, square-edge unshelled 0, instant-format 7. Raw conformance counts for reference only: `rounded-*` 3,022 occurrences in 343 files (squared by tokens/sweeps), `rounded-full` 494 in 132 files, `truncate`/`line-clamp`/`text-ellipsis` class tokens 102 in 57 files (plus 525 `…` strings in code, mostly messages), `border-radius` literals 12. Not counted by any ratchet: `rounded-full` inside a shell is swept to 0 only because of the descendant selector; outside a shell it renders round (`platform-design-tokens.md` first rule).

### Database — `modules/database.md`

#### F-DB-001 — The employee key is not protected by the database

**Priority** P1 · **Severity** High · **Class** Database · **Confidence** VERIFIED · **Complexity** High · **Session** S03 — Database integrity and recovery · **Status** Partly fixed (#310, #328) · re-checked 19 Nov

- **Severity:** High · **Class:** Database · **Confidence:** VERIFIED
- **Evidence:** 564 columns named `hr_id` or ending `_hr_id` in 330 application tables; 81 carry a
  foreign key. 228 of 559 application tables have no foreign key in either direction. A dated
  snapshot schema named for an `hr_id` casing repair (5 September 2026) shows the convention has
  already failed once.
- **Root cause:** `hr_id` is a text business key the application normalises in code
  (`src/lib/hr-id.ts`); tables were added module by module without a constraint to the employee
  master.
- **Business impact:** a row can name an employee who does not exist, or name the same employee in
  two casings, and nothing refuses it. Every report that joins on the key silently drops or
  double-counts such a row. Payroll, deductions, CRM visits and approvals all key on it.
- **Recommended fix:** in stages, never one migration — (1) a read-only detector that lists, per
  table and column, values with no matching employee and values that differ from the master only by
  case or spacing; (2) repair what it finds; (3) add `NOT VALID` foreign keys table by table,
  starting with money tables, then `VALIDATE`; historical and snapshot tables that must keep a
  leaver's key reference the master too, since employees are never deleted.
- **Possible side effects:** inserts that today succeed with a malformed key will start to fail —
  which is the point, but each writing route must be checked first.
- **Complexity:** High · **Acceptance:** the detector returns zero for every constrained column; the
  count of constrained `hr_id` columns is reported in CI and only rises.

#### F-DB-002 — 156 snapshot schemas, and the first reach their 90-day limit on 24 November

**Priority** P1 · **Severity** Medium · **Class** Database / Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S03 — Database integrity and recovery · **Status** Partly fixed (#319, #324) · re-checked 19 Nov

- **Severity:** Medium · **Class:** Database / Reliability · **Confidence:** VERIFIED
- **Evidence:** 156 non-standard schemas holding 755 tables and 228 MB. On 29 September the
  repository measured 99 schemas and 77 MB (`docs/security/backup-schema-retention.md`), so the
  population grew by more than half in six weeks. The rule there is "kept 90 days from the date in
  its name, then proposed for dropping; nothing is dropped automatically." The oldest,
  dated 26 August, reaches 90 days on 24 November. None is reachable by a browser role (no `USAGE`
  for the anonymous or signed-in roles on any of them — checked).
- **Business impact:** not storage. The list is too long for a person to read, so a snapshot with a
  live dependency is indistinguishable from an inert one, and 745 of these tables have no primary
  key (advisor), which makes each a poor recovery source anyway.
- **Recommended fix:** run the existing `scripts/audit-backup-schemas.mjs` on a schedule and put its
  result on the Needs You board, so the expiry list reaches the owner weekly instead of waiting for
  someone to remember the command.
- **Complexity:** Low · **Acceptance:** the count of schemas older than 90 days is zero or each is a
  named, dated exception.

#### F-DB-003 — Sequential scans dominate four hot tables

**Priority** P1 · **Severity** High · **Class** Performance · **Confidence** VERIFIED · **Complexity** Medium · **Session** S10 — Performance optimization · **Status** Still holds · re-checked 19 Nov

- **Severity:** High · **Class:** Performance · **Confidence:** VERIFIED (counters); cause LIKELY
- **Evidence (since 1 November):** Phoenix CRM visits — 18,309 sequential scans reading 1.89 billion
  rows on a 116 thousand-row table; Phoenix CRM customers — 46,429 scans, 1.17 billion rows on 28
  thousand rows; sales customer map — 11,972 scans, 884 million rows on 106 thousand rows; sales
  fact rollup — 14,031 scans, 253 million rows on 338 thousand rows.
- **Root cause (LIKELY):** predicates that cannot use an index — an `OR` of two equalities, a
  function over the column, or a filter by a non-leading index column. The database rules file
  already records these shapes (`.claude/rules/database.md`).
- **Business impact:** these are the reads behind the reps' daily CRM screens and the sales customer
  pages; they are the largest avoidable load on the database and scale with every visit recorded.
- **Recommended fix:** take the top statements per table from `pg_stat_statements`, `EXPLAIN` each
  under a generic plan, and fix the predicate or add the missing index — one measured statement at
  a time.
- **Complexity:** Medium · **Acceptance:** rows read by sequential scan on each of the four tables
  fall by at least 90% over a comparable twelve-day window.
- **19 November 2026 — still holds; nothing has fallen.** The counters were read again in production.
  The server last restarted cleanly on 12 November at 20:23 Cairo, before the audit's read, and the
  statement counters still run from 1 November, so no counter was reset between the two reads. In the
  six days since the audit: CRM visits, 14,234 more full-table reads and 1.67 billion more rows read
  (about 279 million a day; the audit's total was 1.89 billion); CRM customers, 27,145 more and
  754 million rows; sales customer map, 3,355 more and 188 million rows; sales fact rollup, 6,376 more
  and 90 million rows. Full-table reads are a small share of all scans on the two CRM tables (0.42% and
  0.07%) only because their index reads run to millions, but each full-table read still reads the
  whole table. The rollup has the highest share (18.45%). No commit since the audit targets these
  predicates. The six-day figures above are the baseline the acceptance should be measured against.

#### F-DB-004 — Slow and time-limit-breaching functions

**Priority** P2 · **Severity** Medium · **Class** Performance / Reliability · **Confidence** VERIFIED · **Complexity** Medium · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

- **Severity:** Medium · **Class:** Performance / Reliability · **Confidence:** VERIFIED
- **Evidence (since 1 November):** ten API-called statements have a worst case above the 8-second
  API statement limit. By total time: closing customers read (3,111 calls, mean 614 ms); CRM
  territory customers (42,840 calls, mean 44 ms); sales-versus-target range (6,870 calls, mean
  258 ms); CRM contact master refresh (1,166 calls, mean 1.4 s, worst 9.1 s); CRM seat readiness
  (17,767 calls). By mean: customer directory export (mean 5.6 s, worst 27.7 s); source-of-sales
  sync run (mean 1.5 s, worst 23.1 s); the notification deliveries read (1,375 calls, mean 703 ms).
  The session check runs 558 thousand times at well under a millisecond — healthy.
- **Business impact:** the contact master refresh and the customer directory read sit at or beyond
  the limit, so they fail intermittently rather than slowly; the closing customers read is the
  single most expensive thing users trigger.
- **Recommended fix:** treat the five by-total and three by-mean statements as a named performance
  list; each gets a measured plan and a fix or a cache with a stated freshness.
- **Complexity:** Medium · **Acceptance:** no API-called statement with a worst case over 8 s in a
  twelve-day window; closing customers mean under 250 ms.

#### F-DB-005 — 404 unused indexes and 12 duplicate index definitions

**Priority** P3 · **Severity** Low · **Class** Database · **Confidence** VERIFIED · **Complexity** Low · **Session** S03 — Database integrity and recovery · **Status** Worked on (#340) · not re-checked

- **Severity:** Low · **Class:** Database · **Confidence:** VERIFIED (twelve-day window only)
- **Evidence:** 404 non-unique, non-primary indexes on application tables with zero scans since
  1 November (121 MB); 12 groups of indexes with identical definitions. The advisor reports 433
  across all schemas.
- **Caveat:** twelve days does not cover a monthly closing or a payroll run. An index used once a
  month reads as unused here.
- **Recommended fix:** re-read after a full month-end cycle; drop only indexes unused across it,
  duplicates first.
- **Complexity:** Low · **Acceptance:** duplicates zero; unused list re-measured over 45 days.

#### F-DB-006 — 41 foreign keys without a supporting index

**Priority** P3 · **Severity** Low · **Class** Architecture / Performance · **Confidence** VERIFIED · **Complexity** Low · **Session** S03 — Database integrity and recovery · **Status** Worked on (#330) · not re-checked

- **Severity:** Low · **Class:** Performance · **Confidence:** VERIFIED
- **Evidence:** advisor `unindexed_foreign_keys` count 41, including the sales customer map's brick
  hierarchy key, the deductions publication lines' superseded-by key and the offers template key.
- **Recommended fix:** index the ones on tables above a few thousand rows; leave the rest.
- **Complexity:** Low.

#### F-DB-007 — 88 empty application tables

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Medium · **Session** S03 — Database integrity and recovery · **Status** Its recommendation worked on (REC-040 #348, REC-040 #344, REC-040 #340, REC-040 #324, REC-040 #319) · not re-checked

- **Severity:** Medium · **Class:** Architecture / Technical debt · **Confidence:** VERIFIED (88 of
  559 hold no row); which are dead versus not-yet-used is UNVERIFIED
- **Evidence:** an existence check on every application table. Families that are entirely or mostly
  empty: market awareness (11 of 11 empty or never analysed), HR (8 of 10), production planning
  (11 of 16), recruitment (32 of 55), probation (9 of 14).
- **Business impact:** each empty table is either a feature that was built and never used, a feature
  replaced by another, or a table awaiting its first use. Nobody can tell which from the schema, and
  each still carries policies, grants and code paths to maintain.
- **Recommended fix:** a one-page register — table, owning module, last migration touching it,
  whether any code reads or writes it — and a decision per table: keep, or retire with its code.
  Nothing is dropped without that decision.
- **Complexity:** Medium.

#### F-DB-008 — Three application tables without row-level security

**Priority** P3 · **Severity** Low · **Class** Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Its recommendation worked on (REC-058 #327) · not re-checked

- **Severity:** Low · **Class:** Security (defence in depth) · **Confidence:** VERIFIED
- **Evidence:** the WhatsApp message templates table, the WhatsApp template sends table and the
  business card requests table have row-level security off. Neither browser role holds any
  privilege on them (checked), so they are not exposed today.
- **Recommended fix:** enable row-level security with the same service-role-only posture the other
  556 tables have, so a future grant cannot open them by accident.
- **Complexity:** Low.

#### F-DB-009 — 40 functions executable by the anonymous role

**Priority** P3 · **Severity** Low · **Class** Security / Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S01 — Security and authorization hardening · **Status** Worked on (#350) · not re-checked

- **Severity:** Low · **Class:** Security (hygiene) · **Confidence:** VERIFIED
- **Evidence:** 40 functions in the application schema are executable by the anonymous role. None
  is `SECURITY DEFINER`, and that role holds no table privilege, so a call fails on its first table
  read. Most are trigger functions; four are data readers by name (an employee directory page, an
  employee hierarchy, an audit module count, a broken-accounts list).
- **Recommended fix:** revoke `EXECUTE` from the anonymous and public roles on all 40, and set the
  schema's default privileges so new functions are not executable by them.
- **Complexity:** Low.

#### F-DB-010 — The repository cannot reproduce the production schema

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Medium · **Session** S03 — Database integrity and recovery · **Status** Worked on (#336) · not re-checked

- **Severity:** Medium · **Class:** Reliability · **Confidence:** VERIFIED (counts); impact LIKELY
- **Evidence:** 1,549 ledger rows against 1,194 migration files; two reconciliation exercises in
  October (`docs/security/migration-ledger-reconciliation-2026-10-08.md` and `-10-13.md`) found
  migrations applied without a ledger row and functions superseded such that re-applying a file
  would revert production.
- **Business impact:** production has no point-in-time recovery — seven daily backups are the whole
  recovery story (`AGENTS.md` §2.3). If a rebuild were ever needed, replaying the repository's
  migrations would not produce today's schema.
- **Recommended fix:** a scheduled schema-only dump of production committed (or stored) as the
  reference baseline, and a drift check that compares live function bodies and table definitions
  to it.
- **Complexity:** Medium · **Acceptance:** a fresh database built from baseline plus later
  migrations matches production's catalog on tables, columns, constraints and function digests.

#### F-DB-011 — No point-in-time recovery on a database that pays people

**Priority** P0 · **Severity** High · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S03 — Database integrity and recovery · **Status** Still holds · re-checked 19 Nov

- **Severity:** High · **Class:** Reliability · **Confidence:** VERIFIED from `AGENTS.md` §2.3; the
  plan setting itself was not read from the Supabase dashboard
- **Evidence:** the standing rule states production has no point-in-time recovery and seven daily
  backups; an hourly recovery-snapshot job exists for a named set of tables (its store is the
  `recovery` schema, 58 MB; which tables it covers is set in `docs/security/recovery-snapshots.md`).
- **Business impact:** a bad bulk write at 17:00 can lose up to a day of every module's work except
  the tables the hourly snapshot covers.
- **Recommended fix:** an owner decision, not an engineering one — either enable point-in-time
  recovery, or write down which tables the hourly snapshot covers, which it does not, and accept
  the gap in writing.
- **Complexity:** Low to decide.

#### F-DB-012 — Two storage buckets accept any file type; one has no size limit

**Priority** P3 · **Severity** Low · **Class** Architecture / Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

- **Severity:** Low · **Class:** Security · **Confidence:** VERIFIED (bucket settings); the
  application-side checks were not read here (see the platform record)
- **Evidence:** the job exports bucket has neither a size limit nor a type restriction; the sales
  imports, employee photos, WhatsApp inbox media and held notification attachments buckets have no
  type restriction.
- **Recommended fix:** set the bucket-level type list and size limit to match what each upload
  route already validates, so the bucket refuses what the route would.
- **Complexity:** Low.

#### F-DB-013 — An active edge function with no source in the repository

**Priority** P2 · **Severity** Medium · **Class** Architecture / Security · **Confidence** VERIFIED · **Complexity** Low · **Session** S03 — Database integrity and recovery · **Status** Worked on (#340) · not re-checked

- **Severity:** Medium · **Class:** Security / Architecture · **Confidence:** VERIFIED
- **Evidence:** the production project runs one edge function, `summarize-thread` — active, at
  version 25, created 9 May 2026 and last changed 13 May 2026, requiring a signed token. The
  repository has no `supabase/functions/` folder, and the only mention of the name anywhere under
  `src/`, `app/`, `supabase/`, `docs/` or `scripts/` is a comment in an archived July migration
  calling it "unrelated". No application code calls it.
- **Business impact:** code is deployed in the production project that nobody can read from the
  repository, review, or redeploy. What it does, what secrets it holds and what it can reach are
  unknown from here. It has not changed in six months, which suggests it is abandoned.
- **Recommended fix:** read the deployed source from the Supabase dashboard; if nothing uses it,
  the owner decides to remove it; if something does, commit its source and document its caller.
- **Complexity:** Low · **Acceptance:** either the function is gone, or its source is in the
  repository with a named owner and caller.

### Engineering, tests and CI — `modules/engineering.md`

#### F-ENG-001 — The largest files are too large to change safely

**Priority** P1 · **Severity** High · **Class** Architecture · **Confidence** VERIFIED · **Complexity** High · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Still holds · re-checked 19 Nov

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

#### F-ENG-002 — Fifteen domain files import from the component layer

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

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

#### F-ENG-003 — 34 route and page files reach the database directly

**Priority** P2 · **Severity** Medium · **Class** Architecture · **Confidence** VERIFIED · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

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

#### F-ENG-004 — No schema validation at the API boundary

**Priority** P1 · **Severity** High · **Class** Security / Reliability · **Confidence** VERIFIED · **Complexity** High · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Still holds · re-checked 19 Nov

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

#### F-ENG-005 — Status codes are chosen by matching error-message text

**Priority** P2 · **Severity** Medium · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Medium · **Session** S07 — API boundary — validation, errors, shared guards · **Status** Queued · no change seen on main

- **Files:** `app/api/report-it/submit/route.ts:19-28` (the pattern, repeated per route file).
- **Description:** a 403 is returned when the message starts with `"Forbidden:"`, a 401 when it
  contains the word "authentication", otherwise 400. Rewording a message changes the status code,
  and a genuine server fault is reported as a client error.
- **Recommended fix:** typed error classes (`ForbiddenError`, `AuthenticationError`,
  `ValidationError`, `NotFoundError`) thrown by the domain layer and one shared
  `toErrorResponse()` in `src/lib/http/`; unknown errors become 500 and are reported.
- **Complexity:** Medium. **Acceptance:** one helper; no per-file `isForbidden`.

#### F-ENG-006 — `any` is concentrated in the two CRM domains

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Files:** `src/lib/crm` (46 uses), `src/lib/phoenix-crm` (31), `src/lib/recruitment` (11),
  `src/lib/sales` (9), `src/lib/outstation` (6).
- **Description:** 178 uses in all — low for the size — but 77 sit in the code that computes visits,
  coverage and KPIs, where a wrong shape becomes a wrong figure on a manager's board.
- **Recommended fix:** generate database row types once (`generate_typescript_types`) and replace
  the casts in the CRM read paths first.
- **Complexity:** Medium.

#### F-ENG-007 — 89 suppressed React-hook warnings

**Priority** P2 · **Severity** Medium · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Medium · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Files:** 47 `react-hooks/set-state-in-effect` and 42 `react-hooks/exhaustive-deps`
  suppressions across `src/components`.
- **Description:** each one is a place where a screen sets state from an effect or reads a stale
  value on purpose. Some are correct; together they are the usual source of "the screen showed the
  old number until I refreshed".
- **Recommended fix:** review them screen by screen; replace state-from-effect with derived values
  or a keyed remount; keep only the suppressions that carry a written reason.
- **Complexity:** Medium. **Confidence note:** the count is VERIFIED; that any individual
  suppression hides a defect is UNVERIFIED.

#### F-ENG-008 — Nearly every component is a client component

**Priority** P2 · **Severity** Medium · **Class** Performance · **Confidence** LIKELY · **Complexity** Medium · **Session** S10 — Performance optimization · **Status** Queued · no change seen on main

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

#### F-ENG-009 — 11 error boundaries for 516 pages, and no not-found page

**Priority** P2 · **Severity** Medium · **Class** UX / Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S09 — Interface standardization · **Status** Queued · no change seen on main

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

#### F-ENG-010 — Most tests pin source text, which blocks refactoring

**Priority** P1 · **Severity** High · **Class** Reliability · **Confidence** LIKELY · **Complexity** High · **Session** S12 — Testing and continuous integration · **Status** Still holds · re-checked 19 Nov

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

#### F-ENG-011 — Eleven domain folders have no test that names them

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** LIKELY · **Complexity** Medium · **Session** S12 — Testing and continuous integration · **Status** Queued · no change seen on main

- **Files:** `src/lib/conversations`, `devices`, `employee-lifecycle`, `geocoding`, `google-maps`,
  `hr-calendar`, `incentives`, `observability`, `pharmacy-master`, `qr`,
  `sales-marketing-intelligence`.
- **Description:** no test file path or import mentions these folder names. They may be covered
  under another name; `incentives` in particular holds an owner-protected file.
- **What would confirm it:** a coverage run — not permitted in this audit.
- **Recommended fix:** confirm with a coverage report, then add behaviour tests where the gap is
  real, `incentives` and `employee-lifecycle` first.
- **Complexity:** Medium.

#### F-ENG-012 — The test runner is hand-rolled and serial by construction

**Priority** P3 · **Severity** Low · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S12 — Testing and continuous integration · **Status** Queued · no change seen on main

- **Files:** `tests/run-tests.ts` (2,856 imports).
- **Description:** every test is imported into one process and registered by hand. It works, and a
  wiring test stops a forgotten registration, but there is no per-test filter, no watch mode and no
  isolation between files beyond what the sharded runner adds.
- **Recommended fix:** keep it — replacing it is not worth the risk — but generate the import list
  from the folder so the registration step cannot be forgotten at all.
- **Complexity:** Low.

#### F-ENG-013 — A stray root `lib/` folder beside `src/lib/`

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S11 — Technical debt — file splits, layering, dead code · **Status** Queued · no change seen on main

- **Files:** `lib/utils.ts` (the only file).
- **Recommended fix:** move it under `src/lib/` and update the alias. **Complexity:** Low.

#### F-ENG-014 — The production build is not part of the release gate

**Priority** P2 · **Severity** Medium · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** Queued · no change seen on main

- **Files:** `.github/workflows/ci.yml:1098-1131`.
- **Description:** the gate requires lint, typecheck and the suite. A change that typechecks but
  fails to build is caught only when the host builds it — the old version keeps serving, silently.
- **Owner context:** this is the owner's recorded decision of 4 November 2026 ("Tests only"), taken
  for CI cost. It is listed here as a known trade-off, not as a defect to reverse; see section 8.
- **Recommended fix:** none to the gate. Add a cheap alert when a `main` commit's deploy has not
  reached `/api/healthz` within a set time, so a silent non-ship is noticed.
- **Complexity:** Low.

#### F-ENG-015 — The CI definition is 1,349 lines, most of it narrative

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S12 — Testing and continuous integration · **Status** Queued · no change seen on main

- **Files:** `.github/workflows/ci.yml`.
- **Description:** the file carries the history of every incident inline. The reasoning is valuable;
  its position makes the pipeline hard to read and easy to break.
- **Recommended fix:** move the narrative to `docs/testing.md` and leave one-line pointers.
- **Complexity:** Low.

#### F-ENG-016 — 63 loose SQL files sit beside the migrations folder

**Priority** P2 · **Severity** Medium · **Class** Database · **Confidence** VERIFIED · **Complexity** Low · **Session** S03 — Database integrity and recovery · **Status** Worked on (#340) · not re-checked

- **Files:** `supabase/20260509_*.sql`, `supabase/20260510_*.sql` and others directly under
  `supabase/`.
- **Description:** these are early schema scripts outside `supabase/migrations/`. Nothing states
  whether each was applied, superseded or abandoned.
- **Business impact:** a rebuild of the schema from the repository cannot be trusted, which matters
  because production has no point-in-time recovery (F-DB-011).
- **Recommended fix:** classify each file (applied and superseded · never applied · still needed),
  move them to `supabase/archive/` with a one-line status each. Do not delete.
- **Complexity:** Low.

#### F-ENG-017 — 299 scripts and 138 package scripts with no index

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** Queued · no change seen on main

- **Files:** `scripts/`, `package.json`.
- **Recommended fix:** a generated `scripts/README.md` (name · one-line purpose · reads or writes
  production · last changed); retire one-off repair scripts into `scripts/archive/`.
- **Complexity:** Low.

#### F-ENG-018 — Documentation is organised by incident, not by reader

**Priority** P3 · **Severity** Low · **Class** Code quality · **Confidence** VERIFIED · **Complexity** Low · **Session** S14 — Operations, observability and housekeeping · **Status** Queued · no change seen on main

- **Files:** `docs/` (232 files).
- **Description:** rules, accounts and history are all present and current, but a person who is not
  the author cannot find "how does leave approval work" without knowing which incident wrote it.
- **Recommended fix:** one generated index per module that links its rules file, its account and its
  tests; this audit's module records can seed it.
- **Complexity:** Low.

#### F-ENG-019 — Four outbound integrations have no timeout

**Priority** P3 · **Severity** Low · **Class** Reliability · **Confidence** VERIFIED · **Complexity** Low · **Session** S05 — Workflow and hand-off fixes · **Status** Its recommendation worked on (REC-050 #356) · not re-checked

- **Files:** `src/lib/zoom/meetings.ts:90,147,189,200,224`; `src/lib/outstation/places-autocomplete.ts`;
  `src/lib/outstation/review-map-image.ts`; `src/lib/sales/master-map/sheets-client.ts`.
- **Description:** 48 of 52 domain files that call an outside service pass an abort signal or a
  timeout; these four do not, so a stalled provider holds the request until the platform kills it.
- **Recommended fix:** one shared `fetchWithTimeout` in `src/lib/http/` and use it in all four.
- **Complexity:** Low.
