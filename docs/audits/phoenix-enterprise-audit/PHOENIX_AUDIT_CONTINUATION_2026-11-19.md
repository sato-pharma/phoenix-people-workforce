# Phoenix enterprise audit — continuation of 19 November 2026

**Continued:** 19 November 2026, 00:50 to 01:31 Cairo; browser pass and role sweep 01:45 to 02:05 Cairo
(section 14); page times read 03:00 Cairo (section 15) · **Audit baseline (unchanged):** `origin/main` at
`10e3a1486a6d7422940c555ad0ef7d1c05f6a118` · **Re-checked against:** `main` at `cb31e8821` (the two later commits,
#547 and #548, name no audit item) · **Branch:** `codex/enterprise-audit`, local only.

This continuation is read-only, like the audit it continues. The only files written are under
`docs/audits/phoenix-enterprise-audit/`. No code, setting, permission, migration or production row was
changed. Production was read with SELECT statements only, on the production project
(`ozucdzovmcqvepbozvqf`), and no personal row is copied into this file. The one exception is by design:
the role sweep in section 14 used the Super Admin's read-only **View as seat**, which writes one audit
row when a view opens and one when it closes — 20 rows for 10 views, 01:56 to 01:59 Cairo. Nothing else
was written; every page was fetched with GET only.

It does three things:

1. It takes up the outstanding assessments in `PHOENIX_AUDIT_PROGRESS.md`, section 6, as far as they can
   be done without a running interface.
2. It records what `main` has done about each of the 211 findings in the six days since the audit.
3. It adds the findings the new work turned up, numbered after the highest existing identifiers.

## 1. Headline

- **The top priority list is a third done.** Of the 28 P0 and P1 findings, 11 are fixed, 7 are partly
  fixed and 10 still hold on today's `main` (section 3). Of the three P0 items, two are fixed. The third,
  point-in-time recovery, is the owner's decision and has not changed.
- **Across all 211 findings:** 45 were re-checked on `main`: 18 are fixed, 10 partly fixed and 11 still
  hold; 4 turned out not to be defects and 2 still cannot be settled without a browser or a Google
  Sheet. Of the other 166, a commit names 22 and the recommendation of 41 more; 103 show no change on
  `main` (section 4).
- **The 15 unverified findings are settled down to 2.** Ten are now VERIFIED, three are REFUTED, and two
  still need a browser or the Google Sheets' owner. Two of them turned out worse than rated: the
  resignation email has been dropping its update text since a template edit on 10 September
  (F-COM-018), and the sales-versus-target pile-up the audit called unverified caused 504s on
  18 November before #542 capped it (F-SAL-011, section 9).
- **The access boundary held where the audit could not look before.** All 352 mutating route files with
  no permission call in their own file were traced to their first write. None is open to a signed-out
  visitor or the wrong role without a check: 242 check a permission or role first, 24 limit the write to
the caller's own record, 82 verify a secret or token first, and 4 check something other than what the
access registry declares (section 6).
- **One real gap.** The Early Birds decision route checks district scope but not the approve
  permission. A Medical Rep can approve or reject the fortnight's pick in the district they compete in, and
  seven read-only company-wide roles can decide any district (new finding F-CRM-016).
- **The database is healthy under its load, but the full-table reads have not fallen.** A 99.46% cache
  hit rate, 29 of 200 connections in use, and no single statement above 3.8% of database time. In the
  six days since the audit, the four hot tables were read in full for another 2.7 billion rows, 1.67
  billion of them on CRM visits (F-DB-003, section 7).
- **The live access settings are small and clean.** One override, which changes nothing; three active
  module locks on two accounts, none with an end date; one read-all grant, with who granted it recorded
  (section 5).
- **The sales dashboard and the published closing disagree by area, not in total.** For October, line
  totals agree to the piastre, but 2.40 million EGP (16.3% of company value) shows in a different area on
  the Source of Sales dashboard than in the published closing. That is 41% of Pedia and 41% of Anti
  Infective. Pedia's Qalubeya shows 1,153,322 on the dashboard against 73,405 in the closing. The nightly
  truth check added since the audit cannot see this. F-SAL-001 is now VERIFIED at High (section 8).
- **The pages the code graph feared for fit a phone.** Twelve of the pages F-UXS-016 listed were opened
  in production at 1440 and 375 pixels wide: none scrolls sideways, and every main area is exactly as
  wide as the screen. The only sideways scroll found is 4 pixels inside the admin menu drawer. Corners
  render square as rendered. The rep portal and Phoenix CRM, the phone pages used daily, were not laid
  out at 375 pixels (section 14).
- **Every role refusal held in production.** Eight seats were viewed read-only: CEO, Finance Manager,
  the three HR seats, SFE Manager, one Medical Rep and one District Manager. No seat opened a page it is
  not meant to open; the two portal seats are turned away from all nine admin pages before the page is
  built. A refused office seat is sent to one of five places hard-coded in each page, two of them the
  wrong shell (F-NAV-003, section 14).
- **Taps are fast; full page loads are slow.** Production keeps its own record of page times, with no
  names. Over 14 days a tap inside the application reached its page in 0.12 to 0.32 seconds, but a full
  load of the rep portal waited 1.7 to 2.0 seconds for the server and 3.1 to 3.3 seconds to look ready at
  the median, past the usual lines of 0.8 and 2.5. One load in ten waits 8 to 11 seconds. Most of the wait
  is the server's (new finding F-PLT-014, section 15). Performance is scored for the first time:
  **provisional 52, Medium confidence**.
- **The office pages are never timed.** The record keeps only portal and admin pages, so 173 of the 533
  pages, 106 of them office pages, have no times at all (new finding F-PLT-015, section 15).
- **The resignation email carries its details again.** The owner answered "Bring details back"; the live
  template was restored at 02:42 and PR 557 has been live since 02:53 Cairo, with no new error in its first
  15 minutes. F-COM-018 is partly fixed: the large editors still hold (section 9).

## 2. What section 6 of the progress file asked for, and what was done

| Outstanding at 13 November | State on 19 November | Where |
| --- | --- | --- |
| Browser pass of every listed page, desktop and 375 pixels | **Done for 12 of the 27 listed pages**, on production in the owner's Chrome (the spare laptop's server was offline). All 12 fit at both widths; 4 named pages and the 10 unnamed ones were not laid out at 375 pixels | Section 14 |
| Per-role browser sweep with denial paths | **Done for 8 seats** through the read-only View as seat: every refusal held. Refusals of changes were not tested — that needs a write sent to production | Section 14 |
| Phone-width (web) experience score | **Scored provisionally: 62, Low confidence** — the rep portal and Phoenix CRM were not laid out at 375 pixels | Scorecard 3.6 |
| Performance score | **Scored provisionally: 52, Medium confidence** — the database side (section 7) and 14 days of production's own page times (section 15). Office pages and each page's script size were not measured | Sections 7 and 15; scorecard 3.9 |
| Live permission overrides, module locks and per-person grants | **Done** — read in production | Section 5 |
| The 185 delegating services not opened | **Done, more widely** — every mutating route file with no permission call in the file (352) traced to its first write | Section 6 |
| Hosting, scheduler and mail-provider dashboards | **Still the owner's** — each provider's own screen | Section 13 |
| Numeric effect of F-SAL-001 | **Done** — October and September compared area by area in production | Section 8 |
| Files of several thousand lines | **Still outstanding** — it needs the file splits of session S11 | Section 13 |
| The 15 unverified findings (section 7 of the progress file) | **Done for 13 of 15** — 10 VERIFIED, 3 REFUTED; F-MKT-013 and F-UXS-016 still need the Google Sheets' owner and the rest of the browser pass (12 of F-UXS-016's 27 pages measured, all fit) | Sections 9 and 14 |

## 3. The 28 top-priority findings on today's `main`

Each was re-read in the code on `main` at `cb31e8821`. F-DB-003 was settled in production (section 7).

| Finding | Priority | Title | Status | Evidence |
| --- | --- | --- | --- | --- |
| F-COM-003 | P0 | Leaver app-password removal uncalibrated | Fixed | #335 "the app-password clear step holds the four controls read off the live page, and its calibration switch is on". `clear-app-passwords.ts:59` now has `APP_PASSWORD_CLEAR_CALIBRATED = true`. |
| F-DB-011 | P0 | No point-in-time recovery | Still holds | `docs/security/recovery-snapshots.md:3` and `AGENTS.md:87` say production has no PITR. The owner chose a zero-cost hourly undo log on 29 Sep. #309 and #367 widened it to money and people tables, but it is not a backup. Owner decision, unchanged. |
| F-PAY-002 | P0 | Held-salary balances rebuilt from a best-effort log row | Fixed | #312 "a published month can never lose its record of who was held". `run-service.ts:~3299-3310` now makes the phase write and the `published` audit row one database call via `markRunPublished`, with a migration. |
| F-COM-001 | P1 | Approval emails sent outside the outbox | Partly fixed | #353 (REC-048): the leave emails (`vacation/email.ts`) and the background interview emails now write an outbox row first and the drain retries them. Still direct `sendPhoenixEmail`: `offers/send.ts:325,408`, `ceo-approvals-email-service.ts:270`, `interview-invitations.ts:284`, `website-apply-confirmation-email.ts:93`. |
| F-COM-002 | P1 | No registry of notice types | Partly fixed | #357 (REC-084): `notification-types.ts` is the registry, and `tests/notification-type-registry.test.ts` fails on an unregistered type. Still hand-kept: `PERSONAL_BELL_CATEGORIES` (`recipients.ts`), and the silent `defaultPolicy` fallback (`policy.ts:78`). |
| F-COM-004 | P1 | Any account can message any employee, no permission or rate limit | Fixed | #316. `app/api/messages/route.ts:48` calls `assertPermission(..., "internal_messages","create")`. `service.ts:545-552` rate-limits per sender, with a separate bucket for email. |
| F-DB-001 | P1 | Employee key not protected by the database | Partly fixed | #310 gives every pay, leave and attendance row a real employee. #328 adds a nightly ratchet so the count of unprotected employee-key columns can only fall. Most of the ~330 tables still have no foreign key to the employee master. |
| F-DB-002 | P1 | 156 snapshot schemas; the oldest reach 90 days on 24 Nov | Partly fixed | #319 drops a snapshot past 90 days only on the owner's recorded decision. #324 records decisions for the 92 that reach 90 days in December. The retention report already ran from the `staging-hr-drift-check.yml` workflow at baseline. I did not confirm it reaches the Needs You board. |
| F-DB-003 | P1 | Sequential scans on four hot tables | Still holds | No commit targets the predicates of the four tables. Read in production on 19 November: in the six days since the audit, full-table reads on the four tables read 2.7 billion more rows, 1.67 billion of them on CRM visits. None has fallen (section 7). |
| F-ENG-001 | P1 | Largest files too large | Still holds | Line counts today: marketing-requests `service.ts` 10,893 (was 10,785), direct-orders 9,259, outstation 7,870, vacation 7,699, `recruitment-workspace.tsx` 6,457, `system-navigation.ts` 5,926. All have grown or stayed the same. |
| F-ENG-004 | P1 | No schema validation at the API boundary | Still holds | `zod` is now imported, but only in the new ChatGPT connector (`src/lib/chatgpt-connector/*`). No file under `app/` imports it. |
| F-ENG-010 | P1 | Tests pin source text | Still holds | `readFileSync` appears in 2,241 of 2,968 test files, against 2,081 of 2,853 at the audit. |
| F-HR-001 | P1 | Employee master has no change history | Fixed | #309 "every employee change and deduction decision is kept": migration `20261113151738_employee_change_log.sql`, plus #367 for follow-ups. |
| F-HR-002 | P1 | Hire and edit are unprotected chains of writes | Partly fixed | #360 (REC-027) records and retries the follow-up steps in `hire_handoff_steps`. The core chain (row, login name, compensation, vacancy close, manager ownership) is still sequential REST calls in `employee-directory.ts:~3266-3295`. |
| F-HR-003 | P1 | Resignation marked completed before the employee is changed | Partly fixed | #356 (REC-028) ends the employee first and stamps "completed" last, with an explicit failure message (`resignations/service.ts:~2462-2600`). Still several separate writes rather than one database function. On cancel, the restore RPC (`:2457`) still runs before the row update. |
| F-MKT-001 | P1 | Report It submit checks sign-in only | Fixed | #313. `app/api/report-it/submit/route.ts:28` calls `assertPermission(..., "report_it","create")`, and `:30` rate-limits at 10 per 10 minutes. |
| F-MKT-002 | P1 | Reading a patient safety report is not logged | Fixed | #313 "every report read is logged". `report-it/service.ts:258-312` writes `report_it_audit_logs` and refuses the read if the row cannot be written. |
| F-MKT-005 | P1 | Direct-order collection has no lock | Fixed | #333 (REC-038). `recordDirectOrderCollection` now calls the `phx_record_direct_order_collection` RPC, which locks the order row (`direct-orders/service.ts:~8046`). |
| F-MKT-008 | P1 | Marketing and direct-order service files of 10,785 and 9,200 lines | Still holds | Now 10,893 and 9,259 lines. |
| F-NAV-001 | P1 | Two hand-maintained portal navigation lists | Still holds | The sync test still allows the drift through `portalCatalogRecordedRoutes()`, fed by `tests/navigation-reachability-backlog.ts` (93 route entries). The layout and catalog were not unified. |
| F-PAY-001 | P1 | Bank-file downloads write no audit row or rate limit | Fixed | #318 "every sheet and bank file download is recorded on its run, and limited per person" (`download-log.ts`, `bank-file-downloads.ts`, downloads route). |
| F-PAY-003 | P1 | A deduction decision overwrites the previous one, no history | Fixed | #309. Migration `20261113151739_deduction_decision_history.sql` adds a trigger that appends every decision change to `deductions_audit`. |
| F-PAY-005 | P1 | Dispute decision is several separate writes | Fixed | #333 (REC-038). `dispute-center/deduction.ts:608-613`: the decision claims the case first (`decision-claim.ts`), and a second decide gets 409. It captures the before-state and undoes on failure, and the "decided" event is written together as the last write. |
| F-RCT-001 | P1 | Oversized recruitment core files | Still holds | `interview-calendar.ts` 3,408 (was 3,372), `candidates.ts` 2,406, `recruitment-workspace.tsx` 6,457. |
| F-RCT-008 | P1 | Hand-off after the employee insert is best-effort, no reconciler | Fixed | #360 (REC-027). The `hire_handoff_steps` ledger records both hiring doors' steps (offer stamp, acceptance row, login, mailbox, candidate hired). The hourly `hire-handoff-reconcile` job retries them, and ones that give up reach the Needs You board. |
| F-SAL-001 | P1 | Five readers compute sales from the fact rollup, not the closing | Partly fixed | #388 (REC-065) runs a nightly sales truth check per month with declared differences, so a gap now alarms. `sos-dashboard.ts`, `sos-report-delivery.ts`, `sos-bi-workbook.ts`, `brick-coverage.ts` and `market-awareness/tracking.ts` have no commits since the audit. The readers were not re-sourced or relabelled. |
| F-UXS-001 | P1 | No shared dialog primitive; about 60 hand-built overlays | Still holds | `src/components/ui` still holds only `use-dialog-a11y.ts`. 46 component files have `role="dialog"` and 58 have `fixed inset-0`. |
| F-UXS-002 | P1 | Destructive confirmation is browser `window.confirm` | Still holds | 49 `window.confirm(` sites in 29 component files remain, down from 58 in 39. `payroll-dashboard.tsx` still has 3. There is no shared confirm dialog in `ui/`. |

**Fixed (11):** F-COM-003, F-PAY-002, F-COM-004, F-HR-001, F-MKT-001, F-MKT-002, F-MKT-005, F-PAY-001,
F-PAY-003, F-PAY-005, F-RCT-008.
**Partly fixed (7):** F-COM-001, F-COM-002, F-DB-001, F-DB-002, F-HR-002, F-HR-003, F-SAL-001.
**Still holds (10):** F-DB-003, F-DB-011, F-ENG-001, F-ENG-004, F-ENG-010, F-MKT-008, F-NAV-001, F-RCT-001,
F-UXS-001, F-UXS-002.

The ten that still hold fall in three groups:

- **One owner decision:** recovery (F-DB-011).
- **Size and structure, which have grown:** the large files (F-ENG-001, F-MKT-008, F-RCT-001), the portal
  lists (F-NAV-001), the dialog primitive and browser confirmations (F-UXS-001, F-UXS-002), and tests that
  pin source text (F-ENG-010).
- **Two technical gaps:** no schema validation at the API boundary (F-ENG-004), and full-table reads on
  four hot tables (F-DB-003).

## 4. Every finding — status on 19 November

The status is taken from three sources, in this order:

1. **Re-checked** — the finding was read again on `main` (section 3, and the findings named in sections 9
   and 10).
2. **Worked on, not re-checked** — a commit on `main` since the baseline names the finding.
3. **Its recommendation worked on, not re-checked** — a commit names the recommendation that answers it
   (the table in `PHOENIX_60_PLUS_RECOMMENDATIONS.md`, section 5).

Anything else is **Queued — no change seen on main**. Commits since the baseline name 35 finding
identifiers and 40 of the 87 recommendations.

| Status | Findings |
| --- | --- |
| **Re-checked — fixed** | **18:** F-COM-003, F-PAY-002, F-COM-004, F-HR-001, F-MKT-001, F-MKT-002, F-MKT-005, F-PAY-001, F-PAY-003, F-PAY-005, F-RCT-008, F-PLT-004, F-MKT-009, F-HR-006, F-HR-021, F-PAY-015, F-SAL-011, F-COM-017 |
| **Re-checked — partly fixed** | **10:** F-COM-001, F-COM-002, F-DB-001, F-DB-002, F-HR-002, F-HR-003, F-SAL-001, F-HR-022, F-COM-007, F-COM-018 |
| **Re-checked — still holds** | **11:** F-DB-003, F-DB-011, F-ENG-001, F-ENG-004, F-ENG-010, F-MKT-008, F-NAV-001, F-RCT-001, F-UXS-001, F-UXS-002, F-RCT-015 |
| **Re-checked — not a defect** | **4:** F-PAY-008, F-SAL-014, F-CRM-015, F-MKT-014 |
| **Re-checked — still unverified** | **2:** F-MKT-013, F-UXS-016 |
| Worked on, not re-checked | 22 |
| Its recommendation worked on, not re-checked | 41 |
| Queued — no change seen on `main` | 103 |
| **New on 19 November** | **4:** F-CRM-016, F-PLT-013, F-PLT-014, F-PLT-015 |
| **Total** | **215** |

The status of each finding is in Appendix A of this file and in the Status column of
`PHOENIX_AUDIT_FIX_BACKLOG.md`, section 2. "Worked on" is not "fixed": a commit can name a finding and
close only part of it, as seven of the re-checked top-priority findings show.

**Three findings outside the top 28 were re-checked because a commit named them:**

- **F-PLT-004 — Fixed by #327 (REC-058).**
- **F-MKT-009 — Fixed by #313.** Read-all access to patient reports is now changed only through
  `phx_report_it_set_dashboard_access`.
- **F-HR-006 — answered by #369 (REC-074).** Automatic probation now covers the field sales managers;
  section 9 has the full verdict.

## 5. Live access settings in production

Read 19 November 2026, read-only. Names are roles and modules, not people.

| Setting | Rows | Reading |
| --- | --- | --- |
| Per-role permission overrides | 1 | Employee, expenses, create = false, set on 4 May. It changes nothing: the compiled default for Employee on expenses is read and export, with no create. |
| Module locks | 7 rows: 3 active, on 2 accounts | Sales and weekly sales locked since 28 September; incentive locked since 16 October. None of the three has an end date. One more lock has passed its end date without being released. |
| Per-person read-all grants | 1 | Read-all on patient safety reports, with the granting account recorded. |

**What this means.** The access the code describes is the access production applies: no override widens
a role. The three open-ended locks are deliberate restrictions, but nothing reminds anyone to review them.
The expired lock still has a row and its release time is not stamped. Neither is a defect on its own.
They are recorded here so the owner can confirm the three locks are still wanted.

## 6. Guard census — every mutating route with no permission call in its own file

**Why.** The audit found 199 mutating route files that make their permission check inside a service, not
in the route file. It opened 14 of those services and sampled 74 routes (F-PLT-002). The rest were not
traced.

**What was done.** Every route file under `app/api` was read on `main` at `cb31e8821`:

- 1,305 route files. **871 change data** (POST, PATCH, PUT or DELETE).
- **352 of those have no permission call in the file:** 294 run on a signed-in session, 53 are scheduled
  jobs and 5 take outside calls.

The count is wider than the audit's 199 because this census counts only explicit permission calls. A role
helper or a service check does not count, so every route that relies on one was traced.

Each of the 352 was followed from the handler into the service until the first database write, outbound
message or outside call. Each was given one verdict:

- **Guarded** — a permission or role check runs first.
- **Guarded to self** — the write is scoped server-side to the caller's own record.
- **Guarded by secret** — a secret, signature, one-time token, code or captcha is verified first.
- **Weak** — a check runs, but not the one the access registry declares.
- **Unguarded** — no check runs before the write.
- **Mismatch** — the check runs after the write.

| Route group | Files | Guarded | Guarded to self | Guarded by secret | Weak | Unguarded | Mismatch |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Administration, sign-in, connectors, webhooks, messages | 106 | 57 | 17 | 30 | 2 | 0 | 0 |
| HR, approvals, attendance, payroll, recruitment, vacations | 97 | 91 | 4 | 1 | 1 | 0 | 0 |
| Direct orders, marketing, market awareness, plans, production planning, territory | 98 | 94 | 3 | 0 | 1 | 0 | 0 |
| Scheduled jobs and the file hand-off, not in the three groups above | 51 | 0 | 0 | 51 | 0 | 0 | 0 |
| **Total** | **352** | **242** | **24** | **82** | **4** | **0** | **0** |

The first three groups were traced by hand from the handler into the service. In the 51 scheduled-job
routes, the shared job-secret check (`assertCronAuthorized`) was confirmed by script to run before any
other step. Most of their POST handlers simply call their GET handler. Two were read by hand: the
morning-job route reads its own address before the check, and the file hand-off uses its own secret and
fails closed when that secret is unset.

**The four weak routes:**

| Route | What it checks | What the registry declares | Effect |
| --- | --- | --- | --- |
| `POST /api/approvals/early-bird/[id]/decision` | That the district is inside the caller's Early Birds scope | `early_birds:approve` (Super Admin and District Manager only) | A Medical Rep can decide their own district's pick; seven read-only company-wide roles can decide any district. **New finding F-CRM-016.** |
| `POST /api/exports/table` | A signed-in session | `overview:read` | Builds a workbook from rows the browser posts. It reads and writes nothing, so the gap is the registry's, not the data's. Part of F-PLT-013. |
| `POST /api/errors/client` | An address rate limit; guests are accepted | A signed-in route | A crash beacon, open to guests on purpose. Body size is capped, and the alert needs a signed reporter. The registry is wrong, not the route. Part of F-PLT-013. |
| `POST /api/direct-orders/report/export` | `direct_orders:read`, after an export rate limit | `direct_orders:export` | Every role that holds read on direct orders also holds export today, so no one gets more than they should. It becomes a gap the day a role is given read without export. Part of F-PLT-013. |

**What the census also showed:**

- **The registry is documentation.** `src/lib/security/access-registry.ts` is read by contract tests only;
  nothing enforces it when a request arrives. It is looser than the code in at least five places, so the
  code is safer than the registry says. Examples: vacations declares `leave:read` for every method, and
  automated payroll declares no permission while the code requires Super Admin or Finance. Eleven
  marketing-request routes have no entry of their own and fall to a catch-all that declares
  `expenses:read`, though the code checks a role, the owner or Super Admin. It is stricter than the code
  in the four weak routes above and in two more places. The screening-question routes also accept
  `admin:update` in place of `recruitment:update`. The weekly mapping template lets the CEO through
  outside the registry. Recorded as F-PLT-013.
- **The email-provider webhook still accepts its secret in the address** as a fallback, with a warning in
  the log (`src/lib/email/brevo-webhook-events.ts:110`). A secret in an address can land in access logs.
  It is recorded here, not as a finding: the header form is the primary path and the fallback is announced.
- **The registry and F-PLT-002.** This census answers the coverage gap in F-PLT-002 for today's code, but
  not its point. A guard that a test reads in the file is not proof that it runs before the first write.
  REC-080 (call each route with no session and with the wrong role, and expect refusal) is still the fix,
  and this census is its first list of expected answers.

## 7. Performance — the database side

Read from production on 19 November 2026 (statement counters since 1 November).

| Measure | Value |
| --- | --- |
| Database time since 1 November | 22.2 hours |
| Table cache hit rate | 99.46% |
| Index cache hit rate | 99.62% |
| Connections in use | 29 of 200 |
| Database size | 3,942 MB (3,833 MB at the audit) |
| Bloated tables | none found |
| The largest single consumer | 3.81% of all database time |
| Statements averaging over 1 second (more than 10 calls each) | 22 |
| Busy statements averaging over 200 ms | 34 |
| Indexes never used since the counters were reset | 1,097, holding 105 MB (the database-warning count, which excludes snapshot schemas, is 430 against 508 accepted) |

**What it shows.** Database time is spread thin: the ten heaviest statements together use about 27%,
and none uses more than 3.81%. Two kinds of statement stand out:

- **A daily schema inventory.** The slowest statement, at 59 seconds average and 78 at most, is
  `scripts/audit-backup-schemas.mjs`. The `staging-hr-drift-check.yml` workflow runs it against production
  at 07:00 Cairo: 22 runs, 21.6 minutes in all. It runs before the working day, so it is noted, not raised.
- **The CRM entry-day reconcile.** `phoenix_crm_rep_entry_days_reconcile_run()` ran 5,030 times since
  1 November, about every five and a half minutes, at 418 ms each. That is 35 minutes, 2.65% of all time.
  It is one of the cache-table rebuilds F-CRM-010 describes, and is noted there.

**F-DB-003 — still holds, and nothing has fallen.** The audit counted full-table reads on four hot
tables. The server last restarted cleanly on 12 November at 20:23 Cairo, before the audit's read, and
the statement counters still run from 1 November. So no counter was reset between the two reads, and
the difference between them is a clean six-day window.

| Table | Full-table reads | Index reads | Full-table share of scans | Rows read by full-table reads | Of those, in the six days since the audit | Live rows |
| --- | --- | --- | --- | --- | --- | --- |
| CRM visits | 32,543 | 7,698,375 | 0.42% | 3.56 billion | **1.67 billion** (about 279 million a day) | 120,422 |
| CRM customers | 73,574 | 105,022,154 | 0.07% | 1.92 billion | 754 million | 28,106 |
| Sales customer map | 15,327 | 1,307,997 | 1.16% | 1.07 billion | 188 million | 105,577 |
| Sales fact rollup | 20,407 | 90,200 | 18.45% | 344 million | 90 million | 337,834 |

The full-table share of scans is small on the two CRM tables only because their index reads run to
millions. Each full-table read still reads the whole table, and the four tables together were read in
full for 2.7 billion rows in six days. The record's acceptance (rows read by full-table reads fall by
90%) is met on none of the four, and no commit since the audit targets their predicates. The six-day
figures are the baseline to measure a fix against.

**Score.** The database side alone would sit at **64, Low confidence**. With production's own page times
(section 15), the scorecard now gives Performance a **provisional 52, Medium confidence**, counted in the
mean.

## 8. F-SAL-001 — how far the five readers are from the published closing

**The question.** F-SAL-001 said five readers compute sales by area from the sales fact rollup, not from
the published closing, so their area figures can differ from the published month. The design was verified
at the audit, but no figure was compared. This section compares them.

**Method.** Read in production, SELECT only, for October 2026 and September 2026. October is the latest
month published on all three lines: Anti Infective on 4 November, Pedia on 10 November, CNS on
11 November. The two sides:

- **The Source of Sales dashboard side** is what `phx_exec_distributor_product` returns. It reads
  `source_of_sales_fact_rollup` with the area as uploaded. Retail value is effective units times the
  factory price, plus direct value.
- **The published closing side** is the closing's distributor and direct parts plus the frozen store
  split (`au.monthly_store_split_net`). The frozen split carries El Qema, EPDA rule 2, the city split,
  the CNS Office read-time respread and the owner's CNS October exception.
- **Like for like.** Only the three tracked lines are compared, with Head Office filtered out. The
  comparison is by value, never by adding units. The closing's own area folds are applied to both sides.

The rebuild of the closing side matches figures already documented, such as the Pedia September total of
2,786,792. Two numbers were read again by hand: the Pedia October total (2,890,887.60 on both sides) and
Qalubeya (below).

**Line totals agree to the piastre. The area split does not.**

| Month · Line | Total on both sides (EGP) | Value shown in a different area | Share of the line | Areas off by 5% or more |
| --- | --- | --- | --- | --- |
| October · CNS | 10,108,214.06 | 509,131 | 5.0% | 25 of 47 |
| October · Anti Infective | 1,711,454.41 | 696,213 | 40.7% | 44 of 46 |
| October · Pedia | 2,890,887.60 | 1,197,510 | 41.4% | 43 of 47 |
| **October · company** | **14,710,556.07** | **2,402,854** | **16.3%** | |
| September · CNS | 11,885,444.55 | 509,696 | 4.3% | 19 of 47 |
| September · Anti Infective | 822,385.45 | 92,945 | 11.3% | 18 of 45 |
| September · Pedia | 2,786,791.65 | 798,444 | 28.7% | 45 of 46 |
| **September · company** | **15,494,621.65** | **1,401,085** | **9.0%** | |

"Value shown in a different area" is half the sum of the area differences: each pound counted in the
wrong area is also missing from the right one.

**The largest October differences (Source of Sales dashboard against the published closing):**

| Line · Area | Dashboard | Published closing | Difference |
| --- | --- | --- | --- |
| Pedia · Qalubeya | 1,153,322 | 73,405 | +1,079,917 (15.7 times the closing) |
| Anti Infective · Haram–Faisal | 262,822 | 16,859 | +245,963 (15.6 times) |
| Anti Infective · Menoufia 1 | 235,345 | 62,287 | +173,058 |
| CNS · Cairo East 2 | 196,265 | 326,923 | −130,657 |
| Anti Infective · Giza–Giza Centers | 161,470 | 52,681 | +108,789 |
| Pedia · Assuit 2 | −24,688 | 46,227 | −70,915 (a negative area on the dashboard) |
| Pedia · Cairo East 2 | −15,984 | 53,069 | −69,053 (a negative area on the dashboard) |
| Anti Infective · Gharbia 1 (Tanta) | 5,454 | 82,010 | −76,557 |

**What causes it.** No value is lost or mispriced. The dashboard shows each sale in the area it was
uploaded to. The closing re-attributes at read time through rules frozen in `au.monthly_store_split_net`,
which the dashboard's function never reads.

- **El Qema (Pedia)** — about half of the October gap. The October El Qema book is 1,196,640, and
  1,123,740 of it is stored on Qalubeya. Qalubeya alone is 90% of Pedia's misplaced value.
- **EPDA rule 2** — about 30%. Anti Infective's October EPDA bulk book of 691,087 is stored on four
  areas (Haram–Faisal, Menoufia 1, Giza and Dakahlia 1). Those four are 593,000 of Anti Infective's
  696,213.
- **The CNS Office respread at read time, plus the owner's October exception** — about 20%. The
  exception is exactly 323,188. The Office golden rule itself explains none of it: it is stamped on the
  stored rows at upload, so both sides carry it.
- **The city split** — the rest. All of September's Anti Infective gap is equal and opposite pairs
  between sister areas: Menoufia, Kafr El-Sheikh, Sohag and Gharbia.

**Two pieces no rule explains:**

- **CNS Cairo East 2 in October.** The closing adds 130,657 there. A rebuild of the Office rule would
  take value away from it, because the area's stored non-Office value is negative. The suspected cause
  is an even-split customer on that area. Not settled.
- **September Assuit.** Assuit 1 and 2 drift by 1,001.53 between the rollup and the published month
  (Anti Infective 222.30, CNS 779.23). This is the declared "September Assuit split stays as published"
  decision, and it is expected.

**Why the nightly check stays green.** #388 added a nightly sales truth check
(`src/lib/reconciliation/checks/sales-truth.ts`), so the audit's "no scheduled check" no longer holds.
But its Source of Sales side adds the closing's own store split back in, on purpose
(`src/lib/sales/sales-truth-report.ts:183-226`, through `loadClosingStoreSplitNet`). Its own comment
explains why: a guard that "cries wolf on the owner's own decisions" would stop being read. The check
therefore proves the rollup and the closing agree once the closing's rules are applied. It never measures
the area figures the dashboard shows, so it stays green over this 2.4 million.

**One more figure for the owner.** The published October closing itself shows Anti Infective Kafr
El-Sheikh 2 at −12,195. The city split moved more value out of that area than it had. Whether a negative
published area figure is intended is a sales-rules question. It is recorded here and not raised as a
finding.

**Effect on F-SAL-001.**

- **Confidence** rises from LIKELY to VERIFIED.
- **Severity** stays High and **priority** stays P1.
- **The cause the record named is confirmed.** The five readers show attribution as uploaded, with no
  label, while the closing applies its rules at read time. It is not a wrong sum, and it is not the
  Office golden rule.
- **The fix** in REC-065 is unchanged: re-source the five readers from the closing, or label them as
  "as uploaded".
- **A second check** belongs beside the truth check: one that compares the dashboard function's area
  figures with the closing for a published month.

## 9. The 15 unverified findings

The progress file listed 15 findings the audit could not settle without a run, live data or a business
answer. Each was read again in the code on `main` at `cb31e8821` and, where data could settle it, in
production with SELECT statements about 01:10 Cairo on 19 November. No row about a person is copied
here. None of the commits named was checked against the live deployment.

| Finding | Confidence | Status on `main` | Severity on re-check | What settled it |
| --- | --- | --- | --- | --- |
| F-HR-006 | UNVERIFIED → **VERIFIED** | Fixed, by owner decision (#369) | Medium → closed | Automatic probation covers the field roles by owner rule (`probation/intelligence/cases.ts:233-239`); in production all 59 field-role joiners of the last 90 days still employed have a case, and the 4 office joiners have none, as ruled |
| F-HR-021 | UNVERIFIED → **VERIFIED** | Fixed (#355) | Low → closed | Each copy of the directory cache checks a shared change stamp every 10 seconds (`employee-directory.ts:554-578`) |
| F-HR-022 | UNVERIFIED → **VERIFIED** | Partly fixed (#317) | Medium, unchanged | The alarm works and reaches Telegram. In 60 days it fired on 21 days; 8 feed gaps over 48 hours, the longest 140 hours; 403 of 1,271 punches arrived more than 24 hours late |
| F-RCT-015 | UNVERIFIED → **VERIFIED** | Still holds | Low → **Medium** | 23 vacant seats and 23 open vacancies, but 2 vacancies have no seat and 2 vacant Medical Representative seats have no vacancy, so the recruiter cannot pick those seats; both screens say “Open Vacancy” |
| F-PAY-008 | UNVERIFIED → **REFUTED** | Not a defect (checked in #401) | Medium → Low (latent) | Reps read the closing engine, published months only (`portal-sales-canonical.ts:222-239`), pinned by a test. A latent difference in months with no target cannot bite today |
| F-PAY-015 | UNVERIFIED → **VERIFIED** | Fixed (#315) | Low → closed | A re-approve of an unchanged accepted claim does nothing (`outstation/service.ts:3726-3751`); the push upserts on the trip |
| F-SAL-011 | UNVERIFIED → **VERIFIED** | Fixed (#542) | Rated too low; Low after the fix | 133 calls in 18 seconds at 17:52 Cairo on 18 November used up the API connections and caused 504s; #542 caps them at 4 per process |
| F-SAL-014 | UNVERIFIED → **VERIFIED** | Not a defect (owner rule) | Low → Information | Both halves are owner rules in `.claude/rules/production-planning.md`; kept as a preservation note |
| F-CRM-015 | UNVERIFIED → **REFUTED** | Not a defect | Low → Information | The route's header names its client, which lives outside the web application; it is registered, boundary-tested and size-capped |
| F-MKT-013 | **UNVERIFIED**, unchanged | Still unverified | Low, unchanged | Both sheet links are live, but neither script sends its version; only the Google Sheets' owner can compare the deployed copy |
| F-MKT-014 | UNVERIFIED → **REFUTED** | Not a defect | Low → Information | Each ROI page states how far its data reaches; the hourly rebuild ran 168 of 168 times in 7 days. No page shows the rebuild time |
| F-COM-007 | UNVERIFIED → **VERIFIED** | Partly fixed (#317, #354) | Medium → Low | The sweep answers at once and hands the robots to the robot service, whose heartbeat is healthy; whether the website has the robot-service address set is on Railway's screen |
| F-COM-017 | UNVERIFIED → **VERIFIED** | Fixed (#349) | Low → Information | A bounce or unsubscribe changes the bounce list only after Brevo's own event log confirms it; the secret's age was not read |
| F-COM-018 | UNVERIFIED → **VERIFIED** | Still held at the re-check; **partly fixed since** (#557, live 02:53) | Low → **Medium** | The validator never requires a payload token. The stored resignation template, edited on 10 September, drops the summary, status and details: 155 resignation emails in 60 days went out without them |
| F-UXS-016 | **UNVERIFIED**, unchanged | 12 of 27 measured, all fit | Medium → **Low** (proposed) | Measured in production at 375 and 1440 pixels on 19 November: none of the 12 scrolls sideways (section 14). Still to measure: 4 named pages and 10 the audit never named |

**Totals.** 10 VERIFIED, 3 REFUTED, 2 still UNVERIFIED. Of the 15: 5 fixed, 2 partly fixed, 2 still
hold, 4 not defects and 2 unsettled. Each finding's record, in its cluster file and in the backlog,
carries a 19 November note with the file and line references.

**Severity.** The register keeps the severity and priority rated on 13 November. The re-ratings in the
table are proposals, recorded in each note. The two that rise, F-RCT-015 and F-COM-018, are live
defects that reach people today.

**Four questions only the owner can answer:**

1. **Resignation email (F-COM-018).** Should it carry the update text, status and details table again,
   or only the employee's name, HR number and date, as the template edited on 10 September does?
   **Answered 19 November, about 02:35 Cairo: "Bring details back".** The live template was restored at
   02:42 (history version 6, recipients unchanged), and PR 557, merged at 02:50 and live since 02:53, makes
   the editor refuse a body that drops the details table.
2. **Unpaired seats (F-RCT-015).** Should the two vacant Medical Representative seats with no open
   vacancy be recruited for, and do the two vacancies with no seat belong to a seat?
3. **A rep's semester figure (F-PAY-008).** When a semester month has sales but no target, should a
   rep's figure count those sales, as it does today? The managers' figure does not.
4. **The deployed sheet scripts (F-MKT-013).** In each of the two Google Sheets, does Extensions → Apps
   Script match `docs/marketing-request-live-sheet.gs` and `docs/direct-orders-live-sheet.gs`, and who
   is on the editor list?

Two more need a provider screen: whether the website has the robot-service address set (F-COM-007),
and when the Brevo webhook secret was last rotated (F-COM-017).

## 10. Database warnings against the accepted baseline

Read from the database provider's advisors on 19 November 2026 and compared with
`docs/security/supabase-advisor-baseline.md`.

| Warning | Count on 19 November | Accepted baseline | Reading |
| --- | --- | --- | --- |
| Row-level security on, no policy (`rls_enabled_no_policy`) | 309 | 309, accepted on 18 November | Unchanged; the baseline explains each group |
| Security-definer functions callable by signed-in users | 11 | 11, accepted since 8 October | The `current_access_*` helpers; unchanged |
| Tables without a primary key (`no_primary_key`) | 768 | — | Nearly all inside snapshot schemas (section 11) |
| Unused indexes (`unused_index`) | 430 | 508 accepted on 14 November | Below the accepted count |
| Several permissive policies on one table | 2 | In progress | `daily_deductions_lines` and `deductions_publication_lines` |
| Auth connection setting | 1 | — | A provider setting; the owner's screen |

No new security warning appeared since the baseline was last accepted.

## 11. Snapshot schemas

| Measure | 13 November (audit) | 19 November |
| --- | --- | --- |
| Non-standard schemas | 156 | 162 (154 dated) |
| Size | — | 345 MB |
| Older than 60 days | — | 75 |
| The oldest | reaches 90 days on 24 November | the same schema, dated 26 August: **90 days on 24 November** |

Six more schemas in six days: they still accumulate at about one a day. #319 and #324 made the 90-day
rule a recorded owner decision, so nothing is dropped without him. The first decision falls due on
24 November. This is item 2 of the owner's questions in the progress file, and it has not moved.

## 12. New findings

Each is written in its cluster record first and then in the backlog, numbered after the highest existing
identifier in its cluster.

| Finding | Priority | Severity | Class | Confidence | Title | Cluster | Session | Answered by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-CRM-016 | P2 | Medium | Security | VERIFIED | The Early Birds decision is authorised by district scope only, so a Medical Rep and read-only managers can decide a district's pick | Phoenix CRM and field analytics (`modules/crm-field.md`) | S01 | REC-057 |
| F-PLT-013 | P3 | Low | Security / Documentation | VERIFIED | The access registry is not applied at run time and disagrees with the code in both directions | Platform, access and operations (`modules/platform.md`) | S12 | REC-080 |
| F-PLT-014 | P2 | Medium | Performance | VERIFIED | Full page loads of the portal miss the usual first-byte and page-ready lines for more than half of loads; one in ten waits 8 to 11 seconds | Platform, access and operations (`modules/platform.md`) | S10 | REC-045 |
| F-PLT-015 | P3 | Low | Observability | VERIFIED | The page-time record keeps only portal and admin pages, so 173 of 533 pages, 106 of them office pages, are never timed | Platform, access and operations (`modules/platform.md`) | S14 | REC-045 |

F-SAL-001 is not new, but it changed: its confidence rose from LIKELY to VERIFIED (section 8).

## 13. Still outstanding

| Item | Why it is still open | What it needs |
| --- | --- | --- |
| Browser pass — the pages not laid out at 375 pixels | 12 of 27 listed pages were measured on 19 November (section 14). The phone-width window was minimised before the rest; no more windows were opened on the owner's screen | `/probation/cases/[caseId]` (needs a case), `/employee-portals/approvals-hub`, `/admin/field-crm`, `/admin/outstation/expense-command`, and the 10 pages the audit never named — measured on the spare laptop's server when it is back, or in a window the owner leaves open |
| Rep portal and Phoenix CRM at 375 pixels, as a rep | Not laid out: a rep's view was fetched, not drawn, and Phoenix CRM pages were left out because opening the customer list or planner adds the territory's carried-over customers (`list.ts:845-865`) | A run on the spare laptop's server, signed in by role only |
| Refusal of a change, per role | Not tested: it means sending a write to production, and if a check were missing the write would go through | A staging run, or the route tests; the census in section 6 is the list of expected refusals |
| Phone-width (web) experience score | Scored provisionally (62, Low confidence) | The two rows above |
| Performance — each page's script size, and the office pages' times | 14 days of production's own page times were read (section 15); the record keeps no office page (F-PLT-015) and no script size | A signed-in reading of each page's scripts, or a size report from the build; the record widened to every signed-in page |
| Hosting, scheduler and mail-provider dashboards | Each is the provider's own screen | The owner |
| Files of several thousand lines read end to end | Sampled only; they have grown since (section 3) | The file splits of session S11 |
| F-MKT-013 — the deployed sheet scripts | Phoenix cannot see the deployed Apps Script copy | The owner of the two Google Sheets (question 4 in section 9) |
| F-UXS-016 — phone width of 35 pages | 12 measured, all fit (section 14); the rest are in the first row of this table | The same |
| The robot-service address and the Brevo webhook secret's age | Each is on the provider's own screen | The owner, on Railway's variables screen and Brevo's webhook screen |
| Three business answers | Questions 2 to 4 in section 9 (question 1 was answered) | The owner |

## 14. Browser pass and role sweep — production, in the owner's Chrome

**Where it ran.** The spare laptop's server was offline (no answer to ping or ssh; its scheduled follow task
failed at 01:26 Cairo), and this laptop had 1.0 to 1.2 GB free, too little for a server of its own. So the
pass ran on production, `https://phoenix-hr.satopharma.com`, signed in as the Super Admin, in the owner's
Chrome through the browser extension, from 01:45 to 02:05 Cairo. Production refuses to be framed
(`X-Frame-Options: DENY`), so each page was opened in a separate window sized to 1440 and to 375 CSS pixels
and measured from the opening tab. A safety read came first: none of the 14 listed paths writes when it
is opened (the holiday calendar fetches with GET; the finance and sales-versus-target database calls are
reads by name).

**What was measured on each page.** Whether the page scrolls sideways (the document's scroll width
against its width); the `main` area's scroll width against its width; every element with a sideways
scroll of its own (`overflow-x` auto or scroll, with wider content), which is the form the fits-the-screen
rule forbids; and every element whose right edge passes the screen.

**Two readings had to be thrown away.** Chrome runs no animation frames in a window it treats as hidden,
so a page that streams in behind a loading screen stayed on its "Loading…" screen in the test windows.
Ten readings were taken on a loading screen; all ten were taken again, with a longer wait or, for Finance
Command Center, with the window's timers driven from the opening tab. The page itself is fast: its
complete HTML arrived in 1.85 seconds. Separately, the 375-pixel window was minimised part-way through
(it then reported 2,133 pixels); the readings taken after that were discarded, and no further windows were
opened on the owner's screen.

### 14.1 The pages

| Listed path | Lands on | 1440 pixels | 375 pixels |
| --- | --- | --- | --- |
| `/admin/data-backup` | the same | Fits | Fits |
| `/admin/approvals-hub` | the same | Fits | Fits (drawer note) |
| `/attendance/holiday-calendar` | the same | Fits | Fits |
| `/admin/finance-command-center` | the same | Fits | Fits (drawer note) |
| `/admin/workflow-control` | the same | Fits | Fits |
| `/admin/ceo-email` | the same | Fits | Fits |
| `/admin/sato-email` | the same | Fits | Fits |
| `/admin/email-templates` | the same | Fits | Fits |
| `/admin/action-center` | `/admin/approvals-hub` | Fits | Fits |
| `/sales/monthly-dashboard` | the same | Fits | Fits |
| `/sales/vs-target` | the same | Fits | Fits |
| `/sales/weekly/dashboard` | the same | Fits | Fits |
| `/admin/phoenix-crm` | `/admin/field-crm` | Fits | Not laid out; its HTML has no `overflow-x-auto` and no fixed minimum width |
| `/admin/outstation/requests` | `/admin/outstation/expense-command` | Fits | Not laid out; the same reading of its HTML |
| `/employee-portals/approvals-hub`, `/employee-portals/actions` | Actions goes to the approvals hub | Opened as a rep and a District Manager in 14.2 | Not laid out |
| `/probation/cases/[caseId]` | — | Not opened: it needs a case | — |

**Fits** means the page does not scroll sideways, `main` is exactly the window's width (1,353 of 1,353
pixels at 1440; 364 of 364 at 375), nothing inside the content scrolls sideways, and nothing passes the
right edge. At 1440 pixels Outstation expenses has two elements past the edge — a decorative shape that
takes no clicks, clipped by its card; the page does not scroll.

- **Drawer note.** On the approvals hub and Finance Command Center at 375 pixels, the admin menu's own
  scroll area holds 312 pixels of content in 308, so the menu drawer scrolls 4 pixels sideways when it is
  open. On the other ten pages it is 0. Low; recorded on F-UXS-016.
- **Square corners.** On Data Backup no visible element has a rounded corner. On Outstation expenses, 360
  elements carry the `rounded-full` class and every one draws at 0 pixels; the only rounded elements are
  Google's two map controls inside the map. The square-edge rule holds as rendered on both.

### 14.2 What each seat sees

**How.** The Super Admin's **View as seat** (`src/lib/auth/seat-view.ts`): it refuses every request but a
read and its own exit, refuses server actions, and refuses the reads that leave a row behind
(`SEAT_VIEW_REFUSED_READS`). Office seats are viewed by role alone. Portal seats need a person: one active
Medical Rep and one active District Manager were chosen from the active logins, and their names are not
recorded here. For each seat its landing page, nine admin pages and, for the portal seats, four portal
pages were fetched with GET, and then the view was closed. All ten views closed (the exit answered 200
each time), and afterwards the owner's own session read the View as seat page as the Super Admin again.
A view applies to every production tab in that browser while it is open, so each was kept to between 2
and 25 seconds; the ten spanned 01:56:23 to 01:58:59 Cairo, and each wrote its two audit rows.

| Seat | Lands on (opens) | Also opens | Refused |
| --- | --- | --- | --- |
| CEO | CEO Command Center | CEO email composer, Achievement Dashboard, Approvals Hub | Data Backup, View as seat, Workflow Control, Finance Command Center, HR command center, Email Templates |
| Finance Manager | Finance Command Center | Approvals Hub | Data Backup, View as seat, CEO email, Workflow Control, HR command center, Achievement Dashboard, Email Templates |
| HR Operations, HR Administration, HR Resourcing (each) | HR command center | Approvals Hub, which takes them to the HR approvals hub | Data Backup, View as seat, CEO email, Workflow Control, Finance Command Center, Achievement Dashboard, Email Templates |
| SFE Manager | SFE Command Center | Achievement Dashboard, Approvals Hub | Data Backup, View as seat, CEO email, Workflow Control, Finance Command Center, HR command center, Email Templates |
| Medical Rep (one person) | Portal overview | Portal approvals hub; Actions goes to the approvals hub; Marketing requests goes back to the overview | All nine admin pages, before the page is built |
| District Manager (one person) | Portal overview | Portal approvals hub, Marketing requests; Actions goes to the approvals hub | All nine admin pages, before the page is built |
| Marketing Manager | — | — | Not viewed: it is a portal seat, so the view needs a person, and none was picked |

**Reading.** No seat opened a page outside its role. The View as seat page refused every seat. The two
portal seats were turned away from every admin page by an HTTP redirect in about 0.2 seconds, before any
page work began.

### 14.3 Where a refused person is sent (F-NAV-003)

Each page writes its own destination for a refusal: `/admin` (Data Backup, CEO email, Finance Command
Center's role check), `/employee-portals` (Workflow Control `page.tsx:16`, Email Templates `page.tsx:18`,
Finance Command Center's first check `page.tsx:20`), `/admin/admin-tools` (View as seat `page.tsx:18`),
`/admin/access` (the Achievement Dashboard, for the HR seats) or the seat's own landing page (the HR
command center for every seat, the Achievement Dashboard for Finance). So a CEO or Finance Manager refused
Workflow Control or Email Templates is first sent to the employee portal — the wrong shell — and is moved
on from there. Nothing opens that should not; the person takes two hops, and the first looks like an
error. It is the same cause as F-NAV-003 (more than one home map), and the same fix — every refusal reads
`resolveLandingPathForRole` — covers it. Recorded as a 19 November note on F-NAV-003, not a new finding.

**Not tested: the refusal of a change.** Every write route in the census (section 6) still rests on the
code, because testing a refusal means sending a write to production.

### 14.4 Times read in passing (not a measurement set)

- Finance Command Center, as the Super Admin: complete HTML in 1.85 seconds.
- The portal overview, fetched on its own: 2.3 seconds for the Medical Rep, 5.5 seconds for the District
  Manager.
- When the nine refused admin pages were fetched at once for a portal seat, each redirected to the
  overview, so the overview was built nine times together: 17.4 seconds each for the Medical Rep, and past
  28 seconds for the District Manager, where the fetches were stopped. One sample under an artificial
  burst: it says the overview's server work does not overlap well, which points at the same heavy reads as
  F-DB-003. Not a new finding.
- CEO Command Center: 10.7 seconds, fetched alongside nine other pages.

## 15. Performance — page times from production's own record

**Where the numbers come from.** Production keeps a record of how long each page takes for the people
using it: the `page_timings` table, added on 1 November 2026 on the owner's word, "hourly medians per
page, 30 days, no names". A small script in every page reports its times when the tab is closed or
hidden. The server sums them by the hour, by page shape (an id becomes `:id`), by kind and by device
class, and keeps the count, the median, the 90th percentile and the worst. No person, login, address or
browser is stored. The record was read with SELECT at 03:00 Cairo on 19 November, over the 14 days from
5 November 03:00 to 19 November 01:00 Cairo.

- **Full load** — the page opened from scratch: a sign-in, a bookmark, a reload. **First byte** is the
  server's share of it. **Looks ready** is when the largest piece of content was painted (Safari does not
  report it).
- **Tap** — a tap inside the application reached its page; timed from the tap to the page drawn.
- **Phone** — a device with four cores or fewer, or 4 GB of memory or less, as the browser reports it.

The yardstick below is the web's usual line for a good page: the first byte within 0.8 seconds, and the
page looking ready within 2.5 seconds. Where the median is past the line, more than half of the loads
missed it.

### 15.1 What the record holds

| Measure | 14 days |
| --- | --- |
| Full loads (counted by first paint) | 8,597; 7,707 of them also reported the first byte |
| Taps inside the application | 4,090 |
| Page shapes | 155 |
| Full loads on the portal | 94% (7,218 of the 7,707 with a first byte) |
| Full loads on a phone | 49% (4,184 of 8,597) |

### 15.2 By shell and device

| Shell and device | Full loads | First byte, median / 90th | Looks ready, median / 90th | Tap, median / 90th |
| --- | --- | --- | --- | --- |
| Portal, phone | 3,988 | 2.0 / 5.5 s | 3.3 / 8.8 s | 0.18 / 0.47 s |
| Portal, larger device | 4,126 | 1.7 / 5.1 s | 3.1 / 7.6 s | 0.15 / 0.29 s |
| Admin, larger device | 287 | 1.1 / 1.8 s | 4.2 / 6.5 s | 0.26 / 0.34 s |
| Admin, phone-class device | 196 | 0.5 / 0.7 s | 0.8 / 1.2 s | — |

160 of the 196 admin loads on a phone-class device are one page, the reps list, which draws little
before its data arrives. The admin shell is a small share of the record: office staff work mostly in
sections the record does not keep (15.5).

### 15.3 The busiest pages

| Page | Full loads | First byte, median / 90th | Looks ready, median / 90th | Taps | Tap, median / 90th |
| --- | --- | --- | --- | --- | --- |
| `/employee-portals/field-crm/visits` | 3,160 | 1.7 / 5.8 s | 3.0 / 9.1 s | 162 | 0.18 / 0.32 s |
| `/employee-portals` (portal overview) | 1,330 | 2.2 / 7.0 s | 3.4 / 10.7 s | 686 | 0.19 / 0.37 s |
| `/employee-portals/field-crm/list` | 860 | 1.9 / 5.7 s | 3.5 / 8.1 s | 337 | 0.29 / 0.69 s |
| `/employee-portals/field-crm/plan` | 455 | 1.7 / 3.6 s | 3.0 / 5.6 s | 48 | 0.14 / 0.16 s |
| `/employee-portals/field-crm/team` | 432 | 1.5 / 4.4 s | 2.7 / 6.3 s | 11 | 0.29 / 0.30 s |
| `/employee-portals/field-crm` | 348 | 2.1 / 5.5 s | 3.6 / 7.5 s | 2,308 | 0.12 / 0.33 s |
| `/admin/reps-list` | 162 | 0.4 / 0.6 s | 0.6 / 1.0 s | 2 | — |
| `/employee-portals/monthly-closing` | 142 | 1.9 / 4.4 s | 3.2 / 6.2 s | 16 | 0.18 / 0.23 s |
| `/employee-portals/weekly-sales` | 95 | 2.1 / 3.6 s | 3.9 / 7.6 s | 10 | 0.32 / 0.48 s |
| `/admin/field-crm` | 76 | 0.9 / 1.5 s | 3.9 / 8.2 s | 8 | 0.82 / 0.84 s |

### 15.4 The slowest pages to look ready, among those with 20 or more full loads

| Page | Full loads reporting it | Looks ready, median / 90th |
| --- | --- | --- |
| `/employee-portals/direct-orders` | 42 | 4.9 / 12.8 s |
| `/employee-portals/vacation-request` | 24 | 2.6 / 11.8 s |
| `/employee-portals/private-calendar` | 54 | 3.5 / 11.3 s |
| `/employee-portals` | 1,220 | 3.4 / 10.7 s |
| `/employee-portals/field-crm/visits` | 2,853 | 3.0 / 9.1 s |
| `/admin/field-crm/validation-reviews` | 47 | 7.6 / 8.7 s |
| `/employee-portals/field-crm/calendar` | 50 | 3.7 / 8.6 s |
| `/employee-portals/business-review` | 31 | 3.4 / 8.3 s |
| `/admin/field-crm` | 74 | 3.9 / 8.2 s |
| `/admin/sfe-command-center` | 28 | 6.1 / 7.8 s |
| `/employee-portals/organogram` | 22 | 7.6 / 7.7 s |

### 15.5 What it shows

- **Taps are fast; full loads are slow.** A tap inside the application reaches its page in 0.12 to 0.32
  seconds at the median on every busy page, and under half a second at the 90th percentile on all but
  two. A full load of the portal is another matter. The median first byte, 1.7 to 2.0 seconds, is two to
  three times the line, and the median page-ready time, 3.1 to 3.3 seconds, is past it. So more than
  half of the portal's full loads miss both. One load in ten makes a rep wait 5 to 6 seconds for the
  server and 8 to 9 seconds for the page; on the portal overview, 7.0 and 10.7. New finding **F-PLT-014**.
- **Most of the wait is the server's.** On the portal the first byte is about half of the page-ready
  time at the median (1.7 of 3.1 seconds) and two-thirds at the 90th percentile (5.1 of 7.6). Phones
  are barely slower than larger devices (3.3 against 3.1 seconds at the median), so the device and its
  download are not the main cost. That points at the server's work for each page: the full-table reads
  of F-DB-003 and the overview's poor overlap seen in section 14.4. The record does not split the
  server's time, so which read costs most is not measured.
- **The page's own data time is not used here.** The record also keeps when the page's first own data
  request answered. It is read when the tab is hidden, so on a page that brings its data with the
  server's answer, the first request of its own can be a later click. The figure then overstates: the
  reps list's 90th percentile is 96 seconds.
- **What the record leaves out.** It keeps a page only when its address starts with `/employee-portals`
  or `/admin` and has at most four parts (`src/lib/observability/page-timing-intake.ts:24`; the table's
  own check says the same). Of the 533 pages in the build on `main` at `9b51c4666`, 173 fall outside.
  106 of them are office pages: sales 34, the workspace 20, recruitment 18, attendance 11, coaching 9,
  leave 5, customer 360 5 and probation 4. The rest are public, print and share pages. Seven deeper
  portal and admin pages are also left out: a rep's day, a manager's day, a team member's visits on a
  date, and a coaching edit. A section whose name holds a digit is filed as an id, so the employee 360
  pages are recorded as `/employee-portals/:id`. New finding **F-PLT-015**.

### 15.6 Script and style size

The sign-in page is public, so it was fetched directly at 03:00 Cairo. Its HTML is 32 KB and answered in
0.40 seconds. It loads 15 scripts: 751 KB, or 237 KB as sent compressed, the largest 233 KB. It also loads
one stylesheet of 573 KB, 75 KB compressed. The build log on `main` prints no sizes, because the builder
in use does not. The scripts of a signed-in page are named only in that page's own HTML. So the script
size of each signed-in page still needs a signed-in reading or a size report from the build
(F-CRM-012, F-ENG-008, REC-045).

### 15.7 The score, and one more status

- **Performance: provisional 52, Medium confidence** (scorecard 3.9). The band is "significant gaps".
  More than half of the portal's full loads miss the line on the pages reps use every day; one load in
  ten waits 8 to 11 seconds for the page; the full-table reads have not fallen (section 7). What holds
  it at the top of the band: taps are fast everywhere, the database has headroom (99.46% cache hits, 29
  of 200 connections, no statement above 3.81% of its time), and the sign-in page sends 237 KB of
  script. The confidence is Medium, not High: it is 14 days of real use on 360 of the 533 pages, but
  office pages and each page's script size were not measured. With it, all fourteen dimensions are
  scored and the mean is 57.5, which rounds to 58.
- **F-COM-018 is now partly fixed.** PR 557 was merged at 02:50 Cairo and production served it from
  02:53 (revision `9b51c4666`). The editor now refuses a body that drops the details its template's
  default carries, and the live resignation template was restored at 02:42. The large editors, the
  record's other half, still hold. The 15-finding totals of section 9 stay as at the re-check.

## 16. Score plan, phase 1, performance stream — first slice (19 November, 03:30 to 04:00 Cairo)

The owner asked for a plan to lift the system score to at least 80 and approved it. This is the first
slice of its performance stream (S10). Production was read with SELECT only; no personal row is quoted.

### 16.1 The full-table reads are not a missing index (F-DB-003, REC-042)

`pg_stat_statements` on production (PostgreSQL 17.6; `hypopg` and `index_advisor` are not installed) was
read for every statement that touches the four hot tables, and the heaviest were planned by hand.

| Statement | Calls | What the plan shows |
| --- | --- | --- |
| Plan items for a set of plans | 44,000 | Already uses the one-a-day index: 981 buffers, 33 ms for three plans. The cost is the customer and place details joined onto every item, not a scan |
| Seat reference (one seat) | 27,000 | 145 buffers to run plus 726 to plan; the seat index is used by the literal and the generic plan. A `SECURITY DEFINER` SQL function, so it is never inlined |
| Seat readiness | 22,225 | Called with up to 150 territories at once (`src/lib/phoenix-crm/server/list.ts:1391`): a company-wide read by design, about 6,000 blocks and 121 ms a call. Only in-flight calls are shared; results are deliberately not kept |
| Save a visit | 8,988 | Every visits lookup in it is indexed. The visits table already carries 17 indexes, so another slows every save |
| Unified visits view (5 reps, 18 days) | about 60,000 | 6,711 buffers and 89 ms. The visits half reads the whole date window (10,129 rows) and keeps 939, because it filters on `COALESCE(rep_hr_id, manager_hr_id)`; the rest is join filtering. An expression index would save about a quarter of that one read at best |
| Work evidence | 22,000 | Pages with OFFSET through `fetchAllRows` (`src/lib/crm/phoenix-work-evidence.ts:265`); a keyset reader, `fetchAllRowsKeyset`, already exists |

**Conclusion.** The full-table reads come from company-wide reads called about 1,200 times a day, plus
the cost of planning them, not from a predicate that lacks an index. No index migration was written: the
one candidate saves a quarter of one read and costs every visit save. The cure is calling them less often
(share or keep the readiness and reference results for a short time, move the work-evidence walk to the
keyset reader, read the plan items without the full customer record), which is a decision inside the
Phoenix CRM module and its locked rules. REC-042's cause moves from "missing indexes" to "call frequency";
its acceptance line (a 90% fall over a matching week) stands.

### 16.2 Every signed-in page is now timed (F-PLT-015)

- **PR 564** (open, 19 Nov) keeps every signed-in section (38 sections of the app, office pages
  included), five parts deep, and keeps Customer 360 and Employee 360 as page names. A test reads `app/`
  and fails when a section is added without the list.
- **The table's check was widened on staging and production at about 03:37 Cairo** (migration
  `20261119033509`), read back from `pg_constraint` (`convalidated = true`). Production held 18,498 rows;
  none failed the new check and none changed.
- F-PLT-015 is **not closed** until PR 564 is merged, production serves it, and an office page appears in
  `page_timings`.
- **Shipped:** PR 564 was merged at 03:48 Cairo on the owner's word; production served it from 03:52
  (revision `5c2b95b67`, then later merges carrying it); `main`'s CI passed; no new error in the app's
  error table after 16 minutes. At 04:10 no office row was recorded yet: the table is written once an
  hour ends, the 03:00 hour had about eight deploys (each restart drops the hour held in memory, as
  before this change), and night hours carry 0 to 9 samples. The first office rows are due after the
  first busy hour, about 10:00 Cairo; that read closes F-PLT-015.

### 16.3 Script size of the ten busiest pages (F-CRM-012, F-ENG-008, REC-045)

The ten busiest pages of the last seven days were taken from production's `page_timings`, then each
page's HTML was fetched in the owner's Chrome (GET only, as the Super Admin; no page script ran) and every
script it names was sized.

| Page | Full loads + taps, 7 days | Script (raw) | Script (sent compressed) |
| --- | --- | --- | --- |
| Field CRM visits | 1,612 + 99 | 1,414 KB | 414 KB |
| Field CRM home | 193 + 1,372 | 1,384 KB | 404 KB |
| Portal overview | 650 + 353 | 1,407 KB | 414 KB |
| Field CRM list | 450 + 231 | 1,414 KB | 414 KB |
| Field CRM team | 287 + 8 | 1,414 KB | 414 KB |
| Field CRM plan | 214 + 30 | 1,414 KB | 414 KB |
| Admin reps list | 98 + 2 | 1,469 KB | 434 KB |
| Company activity report | 1 + 81 | 1,443 KB | 424 KB |
| Portal weekly sales | 51 + 4 | 1,421 KB | 414 KB |
| Admin Field CRM | 46 + 1 | 1,759 KB | 521 KB |

- **17 chunks, 1,108 KB raw and 319 KB compressed, are the same on every one of these pages**: about 78%
  of each page's script is the shell, not the page. The largest five shared chunks are 228, 221, 155, 110
  and 107 KB raw. The weight to cut is in the root layout and the shell's providers, not in a page.
- The HTML itself is 209 to 270 KB on the portal pages and 908 KB to 1,050 KB on the two admin lists.
- **Limit:** read as the Super Admin. The Phoenix CRM portal loads its modules after the first paint, so a
  rep downloads the module's own chunk on top of these figures.

### 16.4 Effect on the score

None yet. By the plan's own rule a score moves only on evidence verified in production. Performance stays
**provisional 52**; its confidence can rise once a week of office-page times has been recorded after PR 564
ships. The mean stays **57.5**.

## Appendix A — status of every finding on 19 November 2026

Every finding, in the order of the backlog register. The same status is in the Status column of `PHOENIX_AUDIT_FIX_BACKLOG.md`, section 2. "Re-checked 19 Nov" was read again on `main`; "not re-checked" means only that a commit names the finding or its recommendation.

| Finding | Priority | Severity | Title | Status on 19 Nov 2026 |
| --- | --- | --- | --- | --- |
| F-COM-003 | P0 | High | The step that removes a leaver's mail app passwords cannot run — its controls were never calibrated | Fixed (#335) · re-checked 19 Nov |
| F-DB-011 | P0 | High | No point-in-time recovery on a database that pays people | Still holds · re-checked 19 Nov |
| F-PAY-002 | P0 | High | Held-salary balances are rebuilt from a log row whose write is allowed to fail silently | Fixed (#312) · re-checked 19 Nov |
| F-COM-001 | P1 | High | Approval-path emails for leave, offers, CEO approvals and interview invitations are sent directly, outside the outbox | Partly fixed (#353) · re-checked 19 Nov |
| F-COM-002 | P1 | High | There is no registry of notice types — 201 literal event types and 111 policy keys are spread across the code | Partly fixed (#357) · re-checked 19 Nov |
| F-COM-004 | P1 | Medium | Any signed-in account can message any employee with company email, with no permission check and no rate limit | Fixed (#316) · re-checked 19 Nov |
| F-DB-001 | P1 | High | The employee key is not protected by the database | Partly fixed (#310, #328) · re-checked 19 Nov |
| F-DB-002 | P1 | Medium | 156 snapshot schemas, and the first reach their 90-day limit on 24 November | Partly fixed (#319, #324) · re-checked 19 Nov |
| F-DB-003 | P1 | High | Sequential scans dominate four hot tables | Still holds · re-checked 19 Nov |
| F-ENG-001 | P1 | High | The largest files are too large to change safely | Still holds · re-checked 19 Nov |
| F-ENG-004 | P1 | High | No schema validation at the API boundary | Still holds · re-checked 19 Nov |
| F-ENG-010 | P1 | High | Most tests pin source text, which blocks refactoring | Still holds · re-checked 19 Nov |
| F-HR-001 | P1 | High | The employee master keeps no change history beyond salary | Fixed (#309, #367) · re-checked 19 Nov |
| F-HR-002 | P1 | High | Hire and edit are chains of independent writes with no compensation | Partly fixed (#360) · re-checked 19 Nov |
| F-HR-003 | P1 | High | "Complete a resignation" marks the record completed before the employee is changed | Partly fixed (#356) · re-checked 19 Nov |
| F-MKT-001 | P1 | Medium | The Report It submit route checks sign-in only, not the report permission | Fixed (#313) · re-checked 19 Nov |
| F-MKT-002 | P1 | High | Reading a patient safety report is not logged — the audit table has no reader or writer | Fixed (#313) · re-checked 19 Nov |
| F-MKT-005 | P1 | Medium | Recording a direct-order collection reads, computes and writes the remainder with no lock or version check | Fixed (#333) · re-checked 19 Nov |
| F-MKT-008 | P1 | High | Two service files of 10,785 and 9,200 lines hold the marketing and direct-order workflows | Still holds · re-checked 19 Nov |
| F-NAV-001 | P1 | High | The portal has two hand-maintained navigation lists that have drifted | Still holds · re-checked 19 Nov |
| F-PAY-001 | P1 | High | Downloading the bank-transfer files and finance sheets of a payroll run writes no audit row and has no rate limit | Fixed (#318) · re-checked 19 Nov |
| F-PAY-003 | P1 | Medium | A deduction decision overwrites the previous one with no history row | Fixed (#309) · re-checked 19 Nov |
| F-PAY-005 | P1 | Medium | A dispute decision is five or six separate writes, with the 'decided' event written last | Fixed (#333) · re-checked 19 Nov |
| F-RCT-001 | P1 | High | Oversized core files | Still holds · re-checked 19 Nov |
| F-RCT-008 | P1 | Medium | Hand-off after the employee insert is best-effort with no reconciler | Fixed (#360) · re-checked 19 Nov |
| F-SAL-001 | P1 | High | Five readers compute sales from the fact rollup, not the closing — area figures can differ from the published month | Partly fixed (#388) · re-checked 19 Nov |
| F-UXS-001 | P1 | High | No shared dialog primitive; about 60 hand-built overlays | Still holds · re-checked 19 Nov |
| F-UXS-002 | P1 | Medium | Destructive confirmation is browser `window.confirm`; one real confirm dialog exists | Still holds · re-checked 19 Nov |
| F-COM-005 | P2 | Medium | No retention or purge rule was found for tablet screen recordings | Its recommendation worked on (REC-059 #321) · not re-checked |
| F-COM-006 | P2 | Medium | The recording upload buffers up to 256 MB in memory, twice, with no concurrency limit | Queued · no change seen on main |
| F-COM-007 | P2 | Medium | One mailbox route runs five robot jobs in series inside a single request | Partly fixed (#317, #354) · re-checked 19 Nov |
| F-COM-008 | P2 | Medium | The daily notification route runs more than 22 jobs in one request with no step budget | Its recommendation worked on (REC-049 #359) · not re-checked |
| F-COM-009 | P2 | Medium | Nine communication files over 1,000 lines mix queueing, rendering, policy and special cases | Queued · no change seen on main |
| F-COM-010 | P2 | Medium | Outbound WhatsApp is outside the notification ledger | Its recommendation worked on (REC-048 #357, REC-048 #353) · not re-checked |
| F-COM-011 | P2 | Medium | At least six separate comment and thread stores, each with its own tables and unread logic | Queued · no change seen on main |
| F-COM-016 | P2 | Medium | An email that fails five times stops for good, with no re-queue action and no alert for a single approval email | Its recommendation worked on (REC-031 #374, REC-048 #357, REC-048 #353) · not re-checked |
| F-COM-019 | P2 | Medium | Mailbox provisioning depends on a vendor console's page layout, with no API | Its recommendation worked on (REC-075 #354) · not re-checked |
| F-COM-020 | P2 | Medium | The mailbox robots run a headless browser without its sandbox inside the web container | Its recommendation worked on (REC-075 #354) · not re-checked |
| F-COM-024 | P2 | Medium | Modules raise approval notices in three different ways | Its recommendation worked on (REC-032 #380) · not re-checked |
| F-CRM-001 | P2 | Medium | The retired vendor's sync, parity and scraper layer is still in the code and on two screens | Queued · no change seen on main |
| F-CRM-002 | P2 | Medium | The visits report and export page the unified visits view with a range and an exact count, against the module's own rule | Queued · no change seen on main |
| F-CRM-004 | P2 | Medium | CRM files of 2,100 to 4,800 lines; the visit save alone is about 556 lines | Queued · no change seen on main |
| F-CRM-005 | P2 | Medium | The offline visit queue has no service worker, a two-hour cap and no queue for managers or place validations | Queued · no change seen on main |
| F-CRM-006 | P2 | Medium | The older CRM week read builds large in-lists per request | Queued · no change seen on main |
| F-CRM-008 | P2 | Medium | Two plan stores run side by side and eight or more modules read them | Its recommendation worked on (REC-007 #394) · not re-checked |
| F-CRM-010 | P2 | Medium | The visit-counting door leans on five cache tables, each with its own rebuild | Queued · no change seen on main |
| F-CRM-012 | P2 | Medium | The whole Phoenix CRM screen folder is client code sent to a phone browser | Queued · no change seen on main |
| F-DB-004 | P2 | Medium | Slow and time-limit-breaching functions | Queued · no change seen on main |
| F-DB-007 | P2 | Medium | 88 empty application tables | Its recommendation worked on (REC-040 #348, REC-040 #344, REC-040 #340, REC-040 #324, REC-040 #319) · not re-checked |
| F-DB-010 | P2 | Medium | The repository cannot reproduce the production schema | Worked on (#336) · not re-checked |
| F-DB-013 | P2 | Medium | An active edge function with no source in the repository | Worked on (#340) · not re-checked |
| F-ENG-002 | P2 | Medium | Fifteen domain files import from the component layer | Queued · no change seen on main |
| F-ENG-003 | P2 | Medium | 34 route and page files reach the database directly | Queued · no change seen on main |
| F-ENG-005 | P2 | Medium | Status codes are chosen by matching error-message text | Queued · no change seen on main |
| F-ENG-007 | P2 | Medium | 89 suppressed React-hook warnings | Queued · no change seen on main |
| F-ENG-008 | P2 | Medium | Nearly every component is a client component | Queued · no change seen on main |
| F-ENG-009 | P2 | Medium | 11 error boundaries for 516 pages, and no not-found page | Queued · no change seen on main |
| F-ENG-011 | P2 | Medium | Eleven domain folders have no test that names them | Queued · no change seen on main |
| F-ENG-014 | P2 | Medium | The production build is not part of the release gate | Queued · no change seen on main |
| F-ENG-016 | P2 | Medium | 63 loose SQL files sit beside the migrations folder | Worked on (#340) · not re-checked |
| F-HR-004 | P2 | Medium | Nothing prevents two open resignations for one person | Its recommendation worked on (REC-028 #356) · not re-checked |
| F-HR-005 | P2 | Medium | Probation runs on two data models joined by a best-effort mirror | Its recommendation worked on (REC-010 #372) · not re-checked |
| F-HR-006 | P2 | Medium | Automatic probation exists only for Medical Representatives | Fixed (#369, owner decision) · re-checked 19 Nov |
| F-HR-007 | P2 | Medium | Leave is read directly from its table by about forty files, each with its own status set | Queued · no change seen on main |
| F-HR-008 | P2 | Medium | "Is this a working day?" is implemented in at least six places | Queued · no change seen on main |
| F-HR-009 | P2 | Medium | HR-id normalisation is re-implemented in at least sixteen private copies | Queued · no change seen on main |
| F-HR-010 | P2 | Medium | Vacation approval writes the step before the request status check in the non-paid branch | Worked on (#333) · not re-checked |
| F-HR-011 | P2 | Medium | Retention themes are replaced by delete-then-insert after the main update | Worked on (#333) · not re-checked |
| F-HR-012 | P2 | Medium | One request runs about twenty-five unrelated daily jobs | Worked on (#359) · not re-checked |
| F-HR-013 | P2 | Medium | Fingerprint-deduction decisions sit in the attendance module behind a role-name check | Its recommendation worked on (REC-057 #320) · not re-checked |
| F-HR-017 | P2 | Medium | The same page is mounted three times and dead code is kept | Queued · no change seen on main |
| F-HR-022 | P2 | Medium | The punch feed depends on one machine and one shared token | Partly fixed (#317) · re-checked 19 Nov |
| F-MKT-003 | P2 | Medium | The Report It list takes an uncapped page size and selects every column | Queued · no change seen on main |
| F-MKT-004 | P2 | Medium | A submitted safety report never changes status and notifies nobody | Its recommendation worked on (REC-033 #360, REC-033 #356) · not re-checked |
| F-MKT-006 | P2 | Medium | A marketing decision checks the status in application code before the write | Worked on (#333) · not re-checked |
| F-MKT-007 | P2 | Medium | Three state machines — the workflow registry guards only four marketing actions | Its recommendation worked on (REC-005 #360, REC-005 #356) · not re-checked |
| F-MKT-009 | P2 | Medium | The per-person read-all grant for safety reports is handed out by hand in SQL, with no screen and no audit row | Fixed (#313) · re-checked 19 Nov |
| F-MKT-011 | P2 | Medium | A pharmacy code is resolved once at capture and never again | Worked on (#405) · not re-checked |
| F-NAV-002 | P2 | Medium | The Super Admin rail is 235 rows in 58 sections while the governing document says 47 | Queued · no change seen on main |
| F-NAV-003 | P2 | Medium | The sidebar logo and the landing page disagree for several seats | Queued · no change seen on main |
| F-NAV-004 | P2 | Medium | Monthly Closing is "alone" for some roles and inside a band for others | Queued · no change seen on main |
| F-NAV-005 | P2 | Medium | About 19 destinations are listed more than once | Queued · no change seen on main |
| F-NAV-006 | P2 | Medium | The same label points at different pages, and the same page carries different labels | Queued · no change seen on main |
| F-NAV-007 | P2 | Medium | "Approvals Hub" names three different things, and the folder names are inverted | Queued · no change seen on main |
| F-NAV-008 | P2 | Medium | Ten portal pages are orphaned mirrors of admin tools | Queued · no change seen on main |
| F-NAV-009 | P2 | Medium | Admin and portal section ids collide | Queued · no change seen on main |
| F-NAV-011 | P2 | Medium | Deduction disputes are not a Needs You adapter | Its recommendation worked on (REC-031 #374) · not re-checked |
| F-NAV-013 | P2 | Medium | Workflow Control and the architecture doc cover only part of the workflow estate | Its recommendation worked on (REC-005 #360, REC-005 #356) · not re-checked |
| F-NAV-020 | P2 | Medium | Only the portal has breadcrumbs | Queued · no change seen on main |
| F-PAY-004 | P2 | Medium | A deduction decision can overwrite a candidate that a publication locked a moment earlier | Worked on (#333) · not re-checked |
| F-PAY-006 | P2 | Medium | Three rounding conventions for money that disagree at half-piastre boundaries | Queued · no change seen on main |
| F-PAY-007 | P2 | Medium | The incentive a person is shown is computed on read and stored nowhere | Its recommendation worked on (REC-066 #401) · not re-checked |
| F-PAY-008 | P2 | Medium | A rep's incentive achievement may not read the published closing the way a manager's does | Not a defect (checked in #401) · re-checked 19 Nov |
| F-PAY-009 | P2 | Medium | Three producers write salary batches, and one approves outside the legacy workflow | Queued · no change seen on main |
| F-PAY-010 | P2 | Medium | A replace-everything publish route is still live with no caller | Queued · no change seen on main |
| F-PAY-011 | P2 | Medium | An expense approved after its payout month was published is picked up by no later run | Its recommendation worked on (REC-029 #337) · not re-checked |
| F-PAY-012 | P2 | Medium | The payroll transition engine, publish, money rules and workbook builders sit in single very large files | Worked on (#337) · not re-checked |
| F-PLT-001 | P2 | Medium | The public vacancy-count endpoint reads three whole tables on every call, with no rate limit and no cache | Queued · no change seen on main |
| F-PLT-002 | P2 | Medium | The route-coverage test proves a guard is written in the file, not that it runs before the first write | Queued · no change seen on main |
| F-PLT-003 | P2 | Medium | The service-role client is used at 2,671 call sites, so row-level security is not the working boundary | Queued · no change seen on main |
| F-RCT-002 | P2 | Medium | A second Chromium launcher beside the shared one | Queued · no change seen on main |
| F-RCT-003 | P2 | Medium | Zoom requests have no timeout | Its recommendation worked on (REC-050 #356) · not re-checked |
| F-RCT-004 | P2 | Medium | Interview calendar copy links never expire and the token lookup is not rate limited | Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked |
| F-RCT-005 | P2 | Medium | Candidate merge is a sequence of separate writes | Worked on (#333) · not re-checked |
| F-RCT-006 | P2 | Medium | Five separate document engines with no shared document base | Queued · no change seen on main |
| F-RCT-007 | P2 | Medium | The careers form and joining form size gates rely on headers or downstream checks | Queued · no change seen on main |
| F-RCT-009 | P2 | Medium | Interview CV upload trusts the declared type and uses its own size number | Queued · no change seen on main |
| F-RCT-010 | P2 | Medium | Acceptance can be blocked by the two vacancy models disagreeing | Its recommendation worked on (REC-034 #382) · not re-checked |
| F-RCT-011 | P2 | Medium | 34 mutating handlers have no permission call in the route file | Queued · no change seen on main |
| F-SAL-002 | P2 | Medium | The fingerprint of an uploaded sales file is computed but never stored | Its recommendation worked on (REC-069 #403) · not re-checked |
| F-SAL-003 | P2 | Medium | Three import front doors write the same tables, so each money rule must be wired three times | Worked on (#395) · not re-checked |
| F-SAL-004 | P2 | Medium | Database calls inside loops on the mapping-save and address-heal paths — up to 2,000 in sequence | Queued · no change seen on main |
| F-SAL-005 | P2 | Medium | About twelve overlapping indexes on the largest sales import table | Worked on (#344) · not re-checked |
| F-SAL-007 | P2 | Medium | Many sales files over 1,500 lines; 44 files build workbooks while 17 use the shared kit | Queued · no change seen on main |
| F-SAL-008 | P2 | Medium | The frozen legacy closing-sheet import still has its write functions, routes and pages | Queued · no change seen on main |
| F-SAL-009 | P2 | Medium | Publishing a closing does not clear the Weekly Stock or Source of Sales dashboard caches | Its recommendation worked on (REC-030 #400) · not re-checked |
| F-SAL-010 | P2 | Medium | The customer master is split across five folders, with nine separate name-folding functions | Worked on (#396) · not re-checked |
| F-UXS-003 | P2 | Medium | Table layer fragmented; 157 files draw a raw `<table` with no shared shell | Queued · no change seen on main |
| F-UXS-004 | P2 | Medium | `zod` is a dependency nobody imports; validation is hand-rolled on both sides | Queued · no change seen on main |
| F-UXS-005 | P2 | Medium | Form accessibility wiring is thin | Queued · no change seen on main |
| F-UXS-007 | P2 | Medium | Page titles and breadcrumbs: metadata on 14 of 516 pages, no breadcrumbs | Queued · no change seen on main |
| F-UXS-010 | P2 | Medium | Clickable non-interactive elements without keyboard support | Queued · no change seen on main |
| F-UXS-011 | P2 | Medium | Type size and colour bypass the tokens at scale | Queued · no change seen on main |
| F-UXS-012 | P2 | Medium | Date/number formatting is ad hoc beside the shared helpers | Queued · no change seen on main |
| F-UXS-013 | P2 | Medium | Heavy client components in the shell and workspaces | Queued · no change seen on main |
| F-UXS-016 | P2 | Medium | Phone width: 35 pages show no table or phone treatment in the code graph | Still unverified · 12 of 27 measured 19 Nov, all fit |
| F-UXS-017 | P2 | Medium | Overlapping primitives: badge, button, select, toast | Queued · no change seen on main |
| F-COM-012 | P3 | Low | The drain's overlap guard is per process, so two instances can both drain | Its recommendation worked on (REC-083 #355) · not re-checked |
| F-COM-013 | P3 | Low | Stale comments name a retired host and a retired email as current | Queued · no change seen on main |
| F-COM-014 | P3 | Low | The Telegram webhook accepts unsigned posts in development while local development reads production data | Worked on (#347) · not re-checked |
| F-COM-015 | P3 | Low | The outbox keeps the full rendered-email input, including pay and probation figures, for 90 days after sending | Its recommendation worked on (REC-059 #321) · not re-checked |
| F-COM-017 | P3 | Low | The Brevo webhook is protected by a shared bearer only — rotation and entropy not confirmed | Fixed (#349) · re-checked 19 Nov |
| F-COM-018 | P3 | Low | Large template editors, and a missing details placeholder silently drops the payload | Partly fixed (#557) · re-checked 19 Nov |
| F-COM-021 | P3 | Low | A tablet wipe has no second-person confirmation — confirm dialog and audit row not verified | Queued · no change seen on main |
| F-COM-022 | P3 | Low | Support-request attachments are stored as name, size and type only — the file itself is not uploaded on this route | Queued · no change seen on main |
| F-COM-023 | P3 | Low | Two identical mailbox gates, and a header comment that still names a removed role | Its recommendation worked on (REC-052 #311) · not re-checked |
| F-CRM-003 | P3 | Low | The locked call-rate targets (AM 2, PM 10) are written as three separate literals | Queued · no change seen on main |
| F-CRM-007 | P3 | Low | Three error shapes inside one cluster | Queued · no change seen on main |
| F-CRM-009 | P3 | Low | Database writes awaited one at a time inside loops | Queued · no change seen on main |
| F-CRM-011 | P3 | Low | A file header describes a data source the file no longer uses | Queued · no change seen on main |
| F-CRM-013 | P3 | Low | Two flat folders of more than 150 files each | Queued · no change seen on main |
| F-CRM-014 | P3 | Low | Families of one-verb handlers that share one body shape | Queued · no change seen on main |
| F-CRM-015 | P3 | Low | A photo upload route with no caller in the web application | Not a defect · re-checked 19 Nov |
| F-DB-005 | P3 | Low | 404 unused indexes and 12 duplicate index definitions | Worked on (#340) · not re-checked |
| F-DB-006 | P3 | Low | 41 foreign keys without a supporting index | Worked on (#330) · not re-checked |
| F-DB-008 | P3 | Low | Three application tables without row-level security | Its recommendation worked on (REC-058 #327) · not re-checked |
| F-DB-009 | P3 | Low | 40 functions executable by the anonymous role | Worked on (#350) · not re-checked |
| F-DB-012 | P3 | Low | Two storage buckets accept any file type; one has no size limit | Queued · no change seen on main |
| F-ENG-006 | P3 | Low | `any` is concentrated in the two CRM domains | Queued · no change seen on main |
| F-ENG-012 | P3 | Low | The test runner is hand-rolled and serial by construction | Queued · no change seen on main |
| F-ENG-013 | P3 | Low | A stray root `lib/` folder beside `src/lib/` | Queued · no change seen on main |
| F-ENG-015 | P3 | Low | The CI definition is 1,349 lines, most of it narrative | Queued · no change seen on main |
| F-ENG-017 | P3 | Low | 299 scripts and 138 package scripts with no index | Queued · no change seen on main |
| F-ENG-018 | P3 | Low | Documentation is organised by incident, not by reader | Queued · no change seen on main |
| F-ENG-019 | P3 | Low | Four outbound integrations have no timeout | Its recommendation worked on (REC-050 #356) · not re-checked |
| F-HR-014 | P3 | Low | Eleven error messages send the user to a schema file that does not exist | Queued · no change seen on main |
| F-HR-015 | P3 | Low | The retention register's owning HR function is unassigned | Queued · no change seen on main |
| F-HR-016 | P3 | Low | Very large files carry whole modules | Queued · no change seen on main |
| F-HR-018 | P3 | Low | Leave policy constants and one per-person exception are written into code | Queued · no change seen on main |
| F-HR-019 | P3 | Low | The leave closure checklist is stale | Queued · no change seen on main |
| F-HR-020 | P3 | Low | Whole-directory reads on single-record actions | Queued · no change seen on main |
| F-HR-021 | P3 | Low | The employee directory cache is per process | Fixed (#355) · re-checked 19 Nov |
| F-HR-023 | P3 | Low | The Cairo-calendar-day helper is copied across modules | Queued · no change seen on main |
| F-HR-024 | P3 | Low | Passing probation sets payroll eligibility and organogram visibility unconditionally | Its recommendation worked on (REC-010 #372) · not re-checked |
| F-HR-025 | P3 | Low | The employee edit route has no per-record scope check | Its recommendation worked on (REC-057 #320) · not re-checked |
| F-MKT-010 | P3 | Low | The ROI refresh route hard-codes two role names instead of a permission | Its recommendation worked on (REC-057 #320) · not re-checked |
| F-MKT-012 | P3 | Low | Share-link tokens are stored in clear; only the passcode is hashed | Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked |
| F-MKT-013 | P3 | Low | Two live-sheet scripts are kept as documentation — the deployed copy was not compared | Still unverified · re-checked 19 Nov |
| F-MKT-014 | P3 | Low | Whether every ROI page shows the age of its data was not confirmed | Not a defect · re-checked 19 Nov |
| F-MKT-015 | P3 | Low | The direct-order and Report It forms are very large single screens filled on a phone — not measured | Queued · no change seen on main |
| F-MKT-016 | P3 | Low | All 97 marketing and direct-order mutation routes leave authorization to the service function | Queued · no change seen on main |
| F-NAV-010 | P3 | Low | The portal's badge switch is hand-written and covers 7 of 11 keys | Queued · no change seen on main |
| F-NAV-012 | P3 | Low | Workflow Control names a registry module that does not exist | Its recommendation worked on (REC-005 #360, REC-005 #356) · not re-checked |
| F-NAV-014 | P3 | Low | The Needs You doc says 22 sources; the registry holds 26 | Queued · no change seen on main |
| F-NAV-015 | P3 | Low | `docs/navigation-restructure.md` is stale | Queued · no change seen on main |
| F-NAV-016 | P3 | Low | Finance Manager is both allowed and excluded on two rows | Its recommendation worked on (REC-057 #320) · not re-checked |
| F-NAV-017 | P3 | Low | The domain layer's comments say eleven; there are twelve | Queued · no change seen on main |
| F-NAV-018 | P3 | Low | A comment says the CEO lands on `/admin/sales-command` | Queued · no change seen on main |
| F-NAV-019 | P3 | Low | Two empty `field-crm` layouts remain | Queued · no change seen on main |
| F-NAV-021 | P3 | Low | The HR rail repeats rows within itself | Queued · no change seen on main |
| F-NAV-022 | P3 | Low | Twenty-four pages are reachable only through an in-page link | Queued · no change seen on main |
| F-PAY-013 | P3 | Low | About 40 payroll handlers carry no guard in the route file — the guard is the service's first call | Queued · no change seen on main |
| F-PAY-014 | P3 | Low | Publish computes its figures before taking the claim, and a claim older than 15 minutes can be taken over | Its recommendation worked on (REC-038 #333) · not re-checked |
| F-PAY-015 | P3 | Low | A second approve on an accepted expense claim re-runs the push to payroll | Fixed (#315) · re-checked 19 Nov |
| F-PAY-016 | P3 | Low | A run can be cancelled in 'ready', after finance may already have executed the bank files | Worked on (#343, #341, #315) · not re-checked |
| F-PAY-017 | P3 | Low | Step saves write draft rows with no per-row version | Its recommendation worked on (REC-038 #333) · not re-checked |
| F-PLT-004 | P3 | Low | On a cold start with the override table unreadable, the compiled defaults silently re-grant revoked permissions | Fixed (#327) · re-checked 19 Nov |
| F-PLT-005 | P3 | Low | Two scheduled routes neither ping the dead-man's switch nor record a heartbeat | Its recommendation worked on (REC-049 #359) · not re-checked |
| F-PLT-006 | P3 | Low | Spreadsheet uploads pass on extension or declared type, with no check of the file's bytes | Queued · no change seen on main |
| F-PLT-007 | P3 | Low | Share-link passcodes from before the scrypt format still verify with an unsalted SHA-256 | Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked |
| F-PLT-008 | P3 | Low | The WhatsApp sign-up route is unauthenticated and relies on the one-time code alone | Worked on (#345) · not re-checked |
| F-PLT-009 | P3 | Low | The only password rule on the application side is eight characters | Its recommendation worked on (REC-058 #327) · not re-checked |
| F-PLT-010 | P3 | Low | Three pieces of inert code in the security path, including a permission granted to nobody | Queued · no change seen on main |
| F-PLT-011 | P3 | Low | The content security policy allows inline styles and images from any https source | Worked on (#342) · not re-checked |
| F-PLT-012 | P3 | Low | The beacon and fallback rate limiters count per instance and reset at every deploy | Worked on (#355) · not re-checked |
| F-RCT-012 | P3 | Low | Uploaded file type checks are declared-type only for hiring photos | Queued · no change seen on main |
| F-RCT-013 | P3 | Low | Two import paths and two error shapes in the recruitment API | Queued · no change seen on main |
| F-RCT-014 | P3 | Low | Near-duplicate handler families | Queued · no change seen on main |
| F-RCT-015 | P3 | Low | Vacancy model difference is not stated on screens | Still holds · re-checked 19 Nov |
| F-RCT-016 | P3 | Low | Email signature address is permanent and unmetered | Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked |
| F-SAL-006 | P3 | Low | The public territory preview token is stored in clear and its lookup is not rate limited | Its recommendation worked on (REC-055 #352, REC-055 #339, REC-055 #334) · not re-checked |
| F-SAL-011 | P3 | Low | Concurrent readers can recompute the same heavy month | Fixed (#542) · re-checked 19 Nov |
| F-SAL-012 | P3 | Low | A live route and its alarm are still named for a retired alert | Queued · no change seen on main |
| F-SAL-013 | P3 | Low | Same-origin protection is global, so per-route calls are inconsistent | Queued · no change seen on main |
| F-SAL-014 | P3 | Low | The Production Planner's language choice is per browser while the stored title is always Arabic | Not a defect (owner rule) · re-checked 19 Nov |
| F-UXS-006 | P3 | Low | Unsaved-changes protection exists in 6 files | Queued · no change seen on main |
| F-UXS-008 | P3 | Low | No `not-found.tsx` | Queued · no change seen on main |
| F-UXS-009 | P3 | Low | Empty states hand-built per module | Queued · no change seen on main |
| F-UXS-014 | P3 | Low | Action wording varies | Queued · no change seen on main |
| F-UXS-015 | P3 | Low | Dark mode is latent infrastructure | Queued · no change seen on main |
| F-UXS-018 | P3 | Low | Positive record — the locked look is mechanically pinned (no action queued) | Queued · no change seen on main |
| F-CRM-016 | P2 | Medium | The Early Birds decision is authorised by district scope only, so a Medical Rep and read-only managers can decide a district's pick | New finding · found 19 Nov |
| F-PLT-013 | P3 | Low | The access registry is not applied at run time and disagrees with the code in both directions | New finding · found 19 Nov |
| F-PLT-014 | P2 | Medium | Full page loads of the portal miss the usual first-byte and page-ready lines for more than half of loads; one in ten waits 8 to 11 seconds | New finding · found 19 Nov |
| F-PLT-015 | P3 | Low | The page-time record keeps only portal and admin pages, so 173 of 533 pages, 106 of them office pages, are never timed | New finding · found 19 Nov |
