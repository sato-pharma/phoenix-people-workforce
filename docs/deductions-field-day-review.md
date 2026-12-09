# Deductions — the field day review (flagged days) and the half-day exception

The account behind the module rules in `.claude/rules/payroll.md` ("A FLAGGED DAY OF THE FIELD DAY
REVIEW CHARGES NOTHING UNTIL A DAY VALUE IS TYPED") and `.claude/rules/payroll-disputes.md` (the Half
Day bullet). The rules are the cue; this file is the evidence.

## What the owner asked for, 8 Dec 2026

Checking the Deductions module before the November second-part salary, in his words:

- "am or pm only must be detected … reps admin days must be detected … less than 3 pm visits for
  medical reps must be detected … managers admins days must be detected for revision"
- "also check reps submitting meetings in non thursday"
- "also detect any vacation rejected by hr and the employee also took it"

Asked what a flagged day should propose, he chose his own answer: "show and make the value by example
0.25 day 0.5 day entered and decided by admin and then value is auto calculated".

So two things were built: the half-day connector now sees a started team's one-half day, and a new
connector raises **questions** — never charges — for the other five.

## What was not being seen (November 2026, read-only on production)

| What | Days | People |
| --- | --- | --- |
| A rep's AM-only or PM-only visit day never raised as a half day | 19 | — |
| A manager's one-half day (before leave is read) | 53 | — |
| A medical rep's Admin work day | 6 | 4 |
| A medical rep's visit day with fewer than 3 PM visits (Sat–Wed) | 28 | 18 |
| A manager's Admin work day | 31 | 12 |
| A medical rep's meeting on a day that is not a Thursday | 23 | 16 |

Rejected leave, 22 Oct – 30 Nov: two people took a rejected leave and recorded nothing — every one of
those days was already a CRM no-activity deduction — and one rejected morning leave was not taken at
all (seven visits were logged that day).

## Part 1 — a started team's visit day is judged by its halves

Until 8 Dec the half-day connector dropped every day `provenWorkedDayKeys` named. That was written for
an **unstarted** Phoenix CRM team, whose visits never reach the visits door, so the rule would have
read a worked half as uncovered. But a **started** team's visits do reach the door, and dropping those
days meant a rep who worked one half only was never shown.

`provenDayIsJudgedByHalves` (`src/lib/deductions/half-day-rule.ts`) lets a proven day through to
`judgeHalfDay` only when all of these hold:

- nothing else proves the day — a trip, a manager's own single visits, an accepted review request, a
  day record or interviews prove the **whole** day and stay a full suppression;
- Phoenix CRM holds no day activity on it — a meeting, training or admin day is not a visit day, and
  the field day review reads those;
- the door credits him **at least as many** Phoenix visits as Phoenix CRM itself holds for him that day
  (`HalfDayEvidence.phoenixVisits`), so no visit of his is invisible to the rule. An unstarted team, or
  a companion the door does not credit, fails this and stays suppressed;
- **none of his Phoenix visits that day was logged without a location** (`visitsWithoutLocation`). The
  door counts such a visit in `phoenixVisits` but it fills no half ("a Phoenix visit with no location
  counts for nothing"), so the count above would pass while a half read as missing out of a missing
  pin. Such a day stays suppressed exactly as it was before 8 Dec — it is never raised as a half day.

Everything else about a half day is unchanged: 0.5 day, approval-only, cleared by any timed trace,
never judged on a Thursday. Account of the rule itself: `docs/deductions-crm-half-day.md`.

## Part 2 — the field day review

A new collector, key `field_day_review`, in `src/lib/deductions/connectors/field-day-review.ts`; the
rule is pure and lives in `src/lib/deductions/field-day-review.ts` (`judgeFieldDayReview`).

### What is flagged

| Kind | Who | When |
| --- | --- | --- |
| Rep admin day | Medical rep | An Admin work day activity in Phoenix CRM, any working day |
| Manager admin day | Anyone else | The same, "for revision" |
| Rep meeting not on Thursday | Medical rep | A meeting or group meeting, Saturday to Wednesday |
| Fewer than three PM visits | Medical rep | A Sat–Wed day with at least one located visit of his own and fewer than 3 PM visits. A pharmacy is never a PM visit. A rep contracted for mornings only (`employees.work_half`) owes no afternoon round and is never counted |
| Rejected leave taken | Field population | A rejected leave request on a day nothing was recorded |

### What is never flagged

- Fridays, confirmed national holidays, a day the company-wide CRM feed looks broken, the CRM cutover
  month, an unfinished month, days before the hire date or after the last working day.
- A day with an **approved** leave, or a calendar review request that was **accepted** — the day is
  answered. This holds even over a flag already valued: the row is retired on the next collection.
- A day with a leave request or a calendar review request **still waiting** (undecided, with another
  approver, returned for edit, or any status the connector has never heard of — an unknown status
  waits, it never reads as an approval) — the same question is not asked twice. **Unless the day's flag
  already carries a typed day value above zero:** a request merely filed afterwards does not take the
  Super Admin's decision away. The row stays, with its value, until the request is actually approved
  or accepted. `requestKeepsDayUnflagged` is the one rule; the connector reads the value beside its own
  ledger rows (`deductions_decisions(applied_value)`) to know.
- A Thursday's PM visits (a morning-only day) and a Thursday meeting.
- A manager's meeting, and a manager's visit count.
- A visit day another source proves was worked (a trip, an accepted review request, interviews), and a
  day with a day activity — that day is asked about the activity, never about its visit count as well.
- **A day another live deduction already charges.** One row per employee-day is the ledger's rule, so
  the connector steps aside and names the day in the collection's warnings with what it was flagged
  for. That is how a rejected leave taken on a day already charged as no-activity is still reported:
  "… on 2026-11-03 (CRM) — Annual — the leave request for this day was rejected by HR, and nothing
  was recorded on it".

### The row

One row per employee-day, however many questions the day raises (they are joined in one reason).
Category `other`, source `field_day_review`, source record `field-day-review:<hr id>:<day>`, born
Pending. `raw_value` 1 is the **ceiling** (one day) and `estimated_amount` the price of that one day
(Base ÷ the month's calendar days). Neither is a proposal.

### A flag costs nothing until a day value is typed

`awaitsReviewerDays` (`src/lib/deductions/types.ts`) is true for a flagged day whose decision carries no
day value. While it is true:

| Where | What happens |
| --- | --- |
| The Deductions screen | The cells read "Enter days", no amount is shown, the month summary counts the row at 0.00 |
| The By Employee card (`summarizeEmployeeMonthCandidates`) | The row is counted at 0 days and 0.00 |
| The category and master workbooks | "Raw Value" and "Estimated Amount" are blank — the one day and its price are a ceiling, not a detected figure |
| The editor | No calendar; an empty day box with 0.25 / 0.5 / 0.75 / 1 buttons, step 0.25, capped at the one day |
| `recordDecision` | "Approved for Payroll" is refused with a Validation message (also at a typed 0); a ticked date never stands in for a typed value |
| `isEligibleForPublish` | false at every status |
| `isConfirmedForPayroll` / `buildDeductionBuckets` | false / 0.00 at every status — the second lock, so payroll cannot charge the ceiling even if a decision row said Approved |
| Payroll's held-back list (`pendingLines`, the Other Deductions step) | The row is listed at 0 days and 0.00 — never "1 day" at the full day's price beside a row nobody valued. Once a value is typed and the row is still Pending, it carries the typed days and their price |
| The Dispute Center (`payrollCharge`) | 0.00 charged, at every status. Every candidate read that feeds it carries `source_system` (the deduction case, the daily-line refund, the weekly-review revision) — without it the second lock is told nothing |
| The HR Operations reports bridge (`chargingCategories`) | An unvalued flag is not a charge on its day, so a reviewed field day can still be written. A flag valued above zero charges the day, and the bridge writes nothing beside it |
| The employee's Deductions page | The row is not listed, and a dispute on it is refused |

Once a day value is typed the amount prices itself by `resolveDecisionCharge`'s ordinary scaling —
0.5 day of a 500.00 day is 250.00 — and the row behaves like any `other` deduction: it still needs
"Approved for Payroll", it is paid through Other deductions, and the employee reads it (and can dispute
it) from the moment the value is above zero. What he reads is the **typed** value and its price
(`mapPortalLedgerRow`): a day valued at 0.25 never shows as "1 day" at the full day's price. A flag valued at 0, or cleared with "Do Not Take Action",
never became a deduction and is never shown to him.

This is the **one** exception to "the employee's page shows every deduction raised against him, decided
or not" (`docs/deductions-employee-portal-ledger.md`): a flag is a question to the Super Admin, not a
deduction raised against the employee. `portalLedgerHidesRow` is the only place it is decided.

### Run order

The connector is registered **last**, after the holiday bridge. It reconciles its own source inside
`other` and nothing else (`reconcilesSourceScope`), because `other` is shared with the holiday bridge,
hand-entered rows and the daily day review. Its own unpublished rows do not claim their days against
itself, so a re-run does not flip the set.

### Two gates of the Half Day connector that are deliberately not copied

- **The first-signal gate.** The Half Day connector judges nobody before his first record of the month.
  Here the absence of a record is the finding itself (a rejected leave taken), so the hire date is the
  only start gate.
- **The GPS-trace gap days.** They protect a rule that reads timed traces. This connector counts logged
  visits and day activities, and a day the company-wide CRM feed looks broken is already skipped.

### A known limit

A flag is a live row on its day. A connector that skips a day another live row claims (the holiday
bridge, the district-manager no-record, the day pushed by hand on Daily Deductions) therefore steps
aside for a flagged day on a **re-run**. In practice a flagged day carries an activity or visits, so
those connectors would not charge it; if the record behind a flag is later removed, the flag is retired
on that run and the charge appears on the next one. The push by hand is refused on a flagged day —
value the flag instead.

## What was entered on the flagged day

Owner, 9 Dec 2026, reading the Other tab before valuing November's flagged days: *"in deduction module
in others show me the type of the admin work they entered and if their a comment also show me"*.

A flagged day's reason says only "Admin work recorded in Phoenix CRM for half a day (Monday)". Under it,
in the same Reason cell (desktop row and phone card), the screen now prints what the person recorded in
Phoenix CRM on that day:

- **the kind** of day activity, by the name the person ticks it under (Admin work, Meeting, Group
  meeting, Training …), and **Whole day** or **Half day**;
- **the comment** typed on it, exactly as written, each line in its own direction so a mixed Arabic and
  English note reads correctly; a day with none reads "No comment written."

Phoenix CRM records no sub-type of admin work: a day activity is its kind, the half-day mark and one
free comment (`phoenix_crm_day_activities.activity_type`, `half_day`, `note`). In November 2026, 37
admin-work entries were recorded, 23 of them with a comment and 25 for half a day.

**Read live, never stored.** A candidate's key is its source, person, month, category and days — not
its reason or evidence — and a re-collect skips a key that already exists (`insertCandidateDrafts`). A
comment written into the connector's evidence would therefore have appeared on new rows only and on none
of the month already collected. So the screen's own route (`app/api/admin/deductions/candidates`) asks
for the entries each time through `loadFieldDayEntries` (`src/lib/deductions/field-day-entries.ts`), the
way it asks for the disputes: one read for the tab, real entries only, and no read at all when the tab
holds no flagged day. `listCandidatesForMonth` — which publish, the exports and payroll also call — is
untouched.

**Display only.** The rule (`field-day-review.ts`) still reads the kind and the half-day mark and
nothing else. A comment clears no flag and proposes no value; the day value is still typed by the Super
Admin.

**A failed read is said.** The route answers `dayEntriesUnavailable` and the row reads "What was
entered in Phoenix CRM could not be read just now", so an entry that could not be read never looks like
a day with no comment. The deductions themselves still load.

A flag with no day activity behind it (fewer than three PM visits, a rejected leave taken) prints
nothing extra. Pinned by `tests/deductions-field-day-entries.test.ts`, which calls the loader against the
in-memory database; 13 parts of the change were broken in turn on 9 Dec 2026 and each one's own
assertion watched to fire (test personas read, every deduction answered, a read with no flagged day, an
empty comment kept as text, the half-day mark ignored, the person matched by the raw id, a failed read
returned empty, the route's two fields, each screen placement, the block on every deduction, the
missing "No comment written.", a comment cut to one line).

## Pinned by

`tests/deductions-field-day-review.test.ts` — the rule and every exception, the locks, the real
`recordDecision` against the in-memory database, the registration and the wiring. Each lock was broken
in turn on 8 Dec 2026 and its own assertion watched to fire (16 breaks, then 5 more for the By Employee card, the workbooks, the
employee's typed value and the morning-only contract, then 12 more for the held-back line, the Dispute
Center's source, the unlocated visit, the request rule and the reports bridge — the last two of those
in `tests/hr-ops-reports-bridge.test.ts`). Also:
`tests/deductions-module-safety.test.ts` (eight collectors, the order),
`tests/deductions-source-scoped-self-claim.test.ts`,
`tests/payroll-deduction-gate-composes-with-publish-rule.test.ts`,
`tests/deductions-supersede-carries-decision.test.ts`.
