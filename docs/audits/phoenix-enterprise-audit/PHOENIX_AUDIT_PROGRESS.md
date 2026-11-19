# Phoenix enterprise audit — progress and continuation checkpoint

**Started:** 13 November 2026, 14:03 Cairo · **Consolidated:** 13 November 2026, 15:00 Cairo ·
**Baseline:** `origin/main` at `10e3a1486a6d7422940c555ad0ef7d1c05f6a118` · **Branch:** `codex/enterprise-audit` ·
**Continued:** 19 November 2026, from 00:50 Cairo; browser pass and role sweep 01:45 to 02:05 Cairo —
`PHOENIX_AUDIT_CONTINUATION_2026-11-19.md` · **Phase 1 re-score:** 19 November 2026, 11:35 Cairo —
835 points, a mean of 59.6, shown as 60 (was 57.5); `PHOENIX_SYSTEM_HEALTH_SCORECARD.md`, sections 1 and 4

This audit is read-only. The only files written are under `docs/audits/phoenix-enterprise-audit/`.
No code, setting, permission, migration or production record was changed, and no fix was started. The
19 November role sweep used the read-only View as seat, which writes one audit row as each view opens and
one as it closes (20 rows, by design).

## 1. Status

| Tracked item | Value |
| --- | --- |
| Total discovered modules | 157 |
| Modules fully audited | 49 |
| Modules partially audited | 108 — read in code; not exercised in a browser, or largest files sampled (12 admin and sales pages and 8 seats' landing pages were opened in production on 19 November) |
| Modules blocked | 0 |
| Current phase | 10 — final consolidation and quality gate: complete; continued on 19 November 2026 |
| Current module | None — every cluster record is written |
| Confirmed findings | 165 verified, of 215 recorded (High 20, Medium 109, Low 86, Critical 0); 3 more re-checked and refuted. At the audit: 150 of 211 |
| Pending verification items | 47 — 45 likely and 2 unverified; each is labelled in the backlog. At the audit: 61 |
| Recommendations created | 87 (Confirmed 65, Proposed 9, Validation Required 13 on 19 November; 62, 8 and 17 at the audit) |
| Follow-up fixes queued | 215 findings in 14 sessions. On 19 November, of 45 re-checked on `main`: 18 fixed, 10 partly fixed, 11 still hold, 4 not defects, 2 unsettled |
| Features recorded for preservation | 433; none proposed for removal; eleven decision records |

## 2. System size at baseline (read from the repository and the production catalogue)

| Measure | Count |
| --- | --- |
| Pages (`page.tsx`), outside `app/dev` | 516 |
| API route handlers (`route.ts`) | 1,256 |
| Domain folders and files in `src/lib/` | 149 |
| Component folders in `src/components/` | 85 |
| Migrations in `supabase/migrations/` | 1,194 |
| Unit and integration test files in `tests/` | 2,853 |
| TypeScript files under `src/` | 4,240 |
| TypeScript files under `app/` | 1,996 |
| Module rule files in `.claude/rules/` | 83 |
| Database tables, functions and size (production, read-only) | 559 tables · 570 functions · 3,833 MB |
| Roles and permission resources | 19 roles · 70 resources |
| Navigation destinations | 366, none dead |

## 3. Phase tracker

| Phase | State | Output |
| --- | --- | --- |
| 1 — System discovery | Complete | `PHOENIX_SYSTEM_INVENTORY.md`; `modules/_all-page-routes.txt`; `modules/_all-api-routes.txt` |
| 2 — Architectural baseline | Complete | Inventory sections 1 and 2; `modules/engineering.md` |
| 3 — Module auditing | Complete, with the limits in section 6 | Twelve cluster records under `modules/` |
| 4 — Cross-module auditing | Complete, from code | `PHOENIX_MODULE_DEPENDENCY_MAP.md` |
| 5 — User-experience auditing | Complete from code; browser pass partly done on 19 November (12 of 27 pages, 8 seats) | `modules/ux-consistency.md`; `modules/navigation-shell.md` |
| 6 — Data, security and reliability | Complete, with the limits in section 6 | `modules/database.md`; `modules/platform.md`; `PHOENIX_ROLE_ACCESS_MATRIX.md` |
| 7 — Future architecture | Complete | `PHOENIX_PROPOSED_STRUCTURE.md`; `PHOENIX_FEATURE_PRESERVATION_MATRIX.md` |
| 8 — Recommendations | Complete | `PHOENIX_60_PLUS_RECOMMENDATIONS.md` |
| 9 — Remediation planning | Complete | `PHOENIX_AUDIT_FIX_BACKLOG.md`; `PHOENIX_FOLLOW_UP_SESSIONS.md` |
| 10 — Final consolidation and quality gate | Complete | `PHOENIX_EXECUTIVE_AUDIT_REPORT.md`, section 15; `PHOENIX_SYSTEM_HEALTH_SCORECARD.md` |

## 4. Cluster tracker

| Cluster | Prefix | Record file | Modules | Fully audited | Findings | State |
| --- | --- | --- | --- | --- | --- | --- |
| Platform, access and operations | PLT | `modules/platform.md` | 13 | 12 | 15 | Complete; F-PLT-013 to F-PLT-015 added 19 November |
| Navigation, shell and action hubs | NAV | `modules/navigation-shell.md` | 13 | 0 | 22 | Complete, from code |
| People and HR | HR | `modules/people-hr.md` | 26 | 15 | 25 | Complete |
| Recruitment and hiring documents | RCT | `modules/recruitment.md` | 20 | 0 | 16 | Complete, large files sampled |
| Payroll and money | PAY | `modules/payroll-money.md` | 10 | 8 | 17 | Complete |
| Sales and closing | SAL | `modules/sales.md` | 17 | 3 | 14 | Complete, large files sampled |
| Phoenix CRM and field analytics | CRM | `modules/crm-field.md` | 14 | 4 | 16 | Complete, large files sampled; F-CRM-016 added 19 November |
| Marketing, orders and pharmacovigilance | MKT | `modules/marketing-orders.md` | 10 | 2 | 16 | Complete, large files sampled |
| Communication, mailboxes and devices | COM | `modules/communication-devices.md` | 25 | 0 | 24 | Complete, from code |
| Engineering, tests and CI | ENG | `modules/engineering.md` | 9 | 5 | 19 | Complete |
| Interface consistency (across all modules) | UXS | `modules/ux-consistency.md` | — | — | 18 | Complete from code; 12 of 27 pages measured in a browser on 19 November |
| Database (production catalogue, read-only) | DB | `modules/database.md` | — | — | 13 | Complete |
| **Total** | | | **157** | **49** | **215** | |

## 5. Completed assessments

- Module inventory and an audit record for each of the 157 modules.
- Feature preservation matrix: 433 features.
- Navigation: every rail, section and row; every destination checked against a page.
- Roles and access: the compiled permission matrix, landing rules and approval authority.
- Cross-module dependencies and ten end-to-end workflows.
- Database: catalogue, keys, row-level security, indexes, usage counters and snapshot schemas.
- Engineering: layering, file size, tests, the release gate and documentation.
- Proposed structure, with every admin section, the HR rail and the portal rail mapped.
- 87 recommendations, 14 follow-up sessions, a scorecard and the executive report.
- **19 November:** the status of every finding on `main`; the 28 top-priority findings and 15 unverified
  findings re-checked; a census of all 352 mutating routes with no permission call in the file; the live
  access settings; the database side of performance; the numeric effect of F-SAL-001; a browser pass of
  12 listed pages at 1440 and 375 pixels and a read-only role sweep of 8 seats, both on production.
- **19 November, 11:35 Cairo — phase 1 re-score.** The method:
  - the counts were re-run on `main` at `44a5ba493`, and the production catalogue was re-read (read-only);
  - 25 fix PRs were confirmed as ancestors of the serving revision;
  - production was checked for the drain lease, the shared rate-limit table and the Early Birds guard.

  The result: seven dimensions moved and Security entered the Sound band. The mean went from 57.5 to
  59.6, shown as 60. Still due: Performance's week of page times and the full-table comparison
  (26 November), the phone pass, and the recovery decision (F-DB-011).

## 6. Outstanding assessments and coverage limits

| Outstanding | Why | What it needs | State on 19 November |
| --- | --- | --- | --- |
| Browser pass of every listed page at desktop and at 375 pixels | The local interface gave no answer on three attempts (last at 14:24 Cairo) | A running interface | **Partly done** — 12 of 27 pages measured on production in the owner's Chrome, all fit (continuation, section 14). Left: the rep portal and Phoenix CRM at 375 pixels, `/probation/cases/[caseId]`, two redirect targets and the 10 unnamed pages |
| Per-role browser sweep with denial paths | Same | A running interface | **Done for 8 seats** through the read-only View as seat — every refusal held; refused office seats land in five different places (F-NAV-003). The refusal of a change was not tested |
| Phone-width (web) experience score | Nothing was measured at phone width | The browser pass above | **Provisional 62, Low confidence** (scorecard 3.6) |
| Performance score | No page load, response time or bundle size was measured | A week of response-time and slow-query figures | **Provisional 52, Medium confidence** (scorecard 3.9): 14 days of production's own page times (continuation, section 15). Script size of the ten busiest pages measured on 19 November (section 16.3); office pages are timed from the 10:00 Cairo hour on 19 November and HR pages under `/hr` from 11:00 (PRs 564 and 581; F-PLT-015 closed). The week's read falls due 26 November |
| Live permission overrides, module locks and per-person grants | They are database rows and were not read | A read-only read of those tables in production | **Done** — continuation, section 5 |
| The 185 delegating services not opened | The access conclusion rests on 14 opened services and a 74-route sample | Open them, or build the guard-before-write harness (REC-080) | **Done** — all 352 traced; continuation, section 6. REC-080 is still the fix |
| Hosting, scheduler and mail-provider dashboards | Not opened | The owner, on each provider's own screen | Still the owner's |
| Numeric effect of F-SAL-001 | The design was verified; no figure was compared | The comparison in REC-065 | **Done** — 2.40 million EGP (16.3%) in a different area in October; continuation, section 8 |
| Files of several thousand lines | Sampled, not read end to end | The file splits in session S11 | Still outstanding; the files have grown |

One top-level application folder is frozen by a standing owner rule. It was not opened and has no rows
in any report.

## 7. Pending verification items

At the audit, 15 findings were unverified: F-HR-006, F-HR-021, F-HR-022, F-RCT-015, F-PAY-008, F-PAY-015,
F-SAL-011, F-SAL-014, F-CRM-015, F-MKT-013, F-MKT-014, F-COM-007, F-COM-017, F-COM-018, F-UXS-016.
On 19 November, 10 were VERIFIED and 3 REFUTED (continuation, section 9). **Two remain unverified:**
F-MKT-013 needs the Google Sheets' owner, and F-UXS-016 needs the rest of the browser pass (12 of its 27
pages were measured on 19 November and all fit; proposed severity Low). F-SAL-001 rose from
LIKELY to VERIFIED, so 45 findings are labelled LIKELY in `PHOENIX_AUDIT_FIX_BACKLOG.md`, section 2.
13 recommendations are classified Validation Required: no finding they answer is verified yet (17 at the audit; REC-065, REC-074 and REC-085 became Confirmed and REC-067 a proposal on 19 November).

## 8. Unresolved questions for the owner

1. The recovery option for production (REC-036) — chosen on the database provider's own screen.
2. The review of the snapshot schemas before the first reaches its limit on 24 November 2026 (REC-040).
3. The eleven decision records DR-01 to DR-11 (`PHOENIX_FEATURE_PRESERVATION_MATRIX.md`, section 4).
4. The five structure questions P-1 to P-5 (`PHOENIX_PROPOSED_STRUCTURE.md`, Part F.3).
5. The single plan store; the money rounding rule; the rule for late-approved expenses.
6. Who may message whom; who owns safety reports; retention periods; the supported offline window.
7. ~~Whether automatic probation is meant to cover every role (F-HR-006).~~ Answered by the owner on
   13-14 November: field roles only (#369).
8. Where these reports are kept. GitHub reports the repository as public (read 13 November 2026, 15:06
   Cairo). The reports list weaknesses that are still open, so they were committed on the local branch
   `codex/enterprise-audit` and were not pushed. Whether the repository is meant to be public was not
   examined by this audit and is not counted among its findings; it is the owner's to confirm.
9. **Added 19 November** (continuation, sections 5, 8 and 9): what the resignation email should carry
   (F-COM-018; answered "Bring details back" on 19 November, live template restored at 02:42 Cairo,
   editor guard in PR 557, merged 02:50 and live since 02:53); whether to recruit for the two unpaired Medical Representative seats (F-RCT-015); whether a
   rep's semester figure should count sales in a month with no target (F-PAY-008); whether the deployed
   sheet scripts match the files in `docs/` (F-MKT-013); whether the three open-ended module locks are
   still wanted; whether a negative area figure in a published closing is intended.

## 9. Next actions

1. The owner reads `PHOENIX_EXECUTIVE_AUDIT_REPORT.md`, section 17 (the 19 November update), and decides
   items 1 and 2 above; the snapshot decision falls due on 24 November.
2. The first follow-up session is S03 — Database integrity and recovery; then S02 and S01. S01 now
   carries F-CRM-016. Each session starts from the status in the backlog's Status column.
3. When the spare laptop's server is back, finish the browser pass: the rep portal and Phoenix CRM pages
   at 375 pixels signed in by role only, and the pages in continuation section 13, first row.

## 10. Continuation checkpoint

Everything needed to resume is in this folder.

- **State:** all ten phases complete, continued on 19 November; the reports are consistent with one another
  at the counts in section 1.
- **Stable identifiers:** modules `XXX-NN`; findings `F-XXX-NNN`; features `FP-XXX-NNN`; recommendations
  `REC-001` to `REC-087`; sessions `S01` to `S14`; decision records `DR-01` to `DR-11`.
- **To continue the audit:** start from section 6 — the outstanding assessments — and add findings to the
  cluster record first, then to the backlog. Never renumber an existing identifier.
- **To start fixing:** copy the prompt of the session concerned from `PHOENIX_FOLLOW_UP_SESSIONS.md`. Each
  session begins by confirming its findings still hold on the current `main`.
- **A cluster record with no "Not inspected" section was not finished;** all twelve have one.
