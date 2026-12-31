# Taking a deduction from the annual leave balance

The account behind the module rule in `.claude/rules/leave-balance.md` (split out of `time-off.md` on 9 Dec 2026) ("A DEDUCTION COUNTED IN DAYS CAN
BE TAKEN FROM ANNUAL LEAVE INSTEAD OF SALARY"). The rule is the cue; this file is the evidence.

## What the owner asked for, 2026-10-09

In his own words: *"make a nother button if someone have a crm with no record or half day day to
instead of deducting from salary add a button deduct from leave balance/entitlment and this when
aoppers in his leave repor must show him the comment that i will write"*.

Four business facts were put to him as multiple choice, because each one changes what an employee is
actually charged:

| Question | His answer |
| --- | --- |
| Which balance | **Annual only** |
| Balance shorter than the deduction | ~~Take what is there, the rest from salary~~ — **replaced 2026-12-09: the whole deduction, and the balance goes below zero** (see "The balance may go below zero") |
| The comment | **Required, shown to the employee exactly as written** (no notification) |
| Undo | **Yes — a "Return to salary" button** |

## Widened the same day: Unpaid Vacation and Insufficient Balance Vacation

Hours after it shipped he asked for it on two more tabs, in his own words: *"also show the deduct
from balance in unpaid and insufficient"*. So the button now covers **four** categories — `crm`,
`crm_half_day`, `unpaid_vacation`, `insufficient_balance_vacation` — all of which are stored in
`days` on production (measured 2026-10-09: 47 live unpaid-vacation rows, 2 insufficient-balance).

**Four gates have to agree, so there is exactly one list.** `LEAVE_BALANCE_CATEGORIES` lives in
`src/lib/deductions/types.ts`, the one module in `deductions/` with no imports at all, because the
admin workspace is a client component and cannot import the charge service. It is read by:

| Gate | Where | What it refuses |
| --- | --- | --- |
| the button | `canTakeFromLeaveBalance`, `deductions-workspace.tsx` | shows nothing on a row it cannot charge |
| the decide guard | `recordDecision`, `service.ts` | deciding a charged row without `viaLeaveBalance` |
| the charge service | `assertChargeable`, `leave-balance.ts` | a category, or a row not counted in days |
| the database function | `phx_deductions_charge_leave_balance` | the same four categories, last word |

A tab that shows a button the server then refuses is the one failure mode worth designing against,
and the widening before this one had the list written out by hand in three of those four places.

**Why charging a vacation day does not double-count.** An unpaid vacation day is a day the annual
balance could **not** pay for — that is why it became a deduction candidate — so its
`v2_vacation_requests.paid_duration_days` is zero, and `requestDays` in
`phx_attendance_balance_inputs` (which every balance reader sums) does not count it. The charge
lands once, in `attendance_annual_balance_charges`. The day is in the leave ledger, but not as a day
the balance paid for, so taking it from the balance now consumes it exactly once.

`insufficient_balance_vacation` exists precisely because the balance was short. Until 2026-12-09
`readLeaveBalance` usually answered `no_balance` there and the dialog said "The employee has no
annual leave balance left to take this from." — and that was the refusal he read on the day he asked
for it to go. Since then the day is charged and the balance goes below zero (see "The balance may go
below zero").

## The first-six-months override — without it the widening was decoration

**The widening above shipped refusing every row of the tab it was asked for.** Measured on production
the same day, after it merged: **every** live `unpaid_vacation` candidate is `first_six_months` — 16
in September 2026, 23 in August, 8 in July, with zero `missing_hire_date` among them. `readLeaveBalance`
refused that reason outright, so the new button on the Unpaid Vacation tab could not charge a single
row. The commit message even recorded the refusal as "the correct answer, not a fault".

Put to the owner as multiple choice, he chose **charge the accrued days and override the block**:

| Option | His answer |
| --- | --- |
| Charge the days he has ACCRUED so far, overriding the first-six-months block | **chosen** |
| Charge his whole first-year entitlement, past what he has accrued | no |
| Only a balance he may already use (refuses every row today) | no |

**The rule was never an absence of entitlement.** A first-year employee accrues
`firstYearAnnualEntitlementDays / 12` = **1.25 days per completed calendar month** from the hire date,
and `getVacationBalancePeriod` already returns that accrual — the six-month rule blocks *requesting*
paid leave. So someone hired 02 Aug 2026 has 1.25 days on 26 Sep 2026, enough for the one unpaid day
that otherwise costs 550 EGP of salary. The Super Admin pressing the button is deliberately spending
days the employee has already earned.

**It is opt-in, in one place.** `calculateVacationPayment({ allowFirstSixMonths: true })` skips the
gate; `calculatePaymentForRequest` passes the caller's flag straight through; the Deductions balance
read is the only caller in the system that sets it. Every leave request, every weekly review and every
payroll read still gets `first_six_months`, and `tests/vacation-calculations.test.ts` fails the moment
that leaks ("Requests before six months should be unpaid" — proven by removing the guard).

What stays refused: `missing_hire_date` (there is no period to accrue over), and a joiner with no
completed month, who has accrued nothing and falls through to the ordinary `no_balance` refusal. The
partial rule is unchanged — 3 days against 1.25 accrued charges 1.25 and leaves 1.75 on salary.

The dialog says so in words before anything is saved: *"Still inside the first six months, so this
spends days already accrued but not yet available to request."* It is worded neutrally like every
other string this app shows — `tests/neutral-wording.test.ts` turned the required `validate` job red
over the first draft of that sentence, naming the file and the line.

## Where it lives on screen

`/admin/deductions`, on any row of those four categories: **Deduct from leave balance** and, once
charged, **Return to salary**. The employee reads the comment in the Vacation Report under "Taken
from your annual leave", rendered `whitespace-pre-wrap break-words` so his own line breaks survive.

## The split when the balance is short — retired 2026-12-09

From 2026-10-09 to 2026-12-09 `planLeaveBalanceCharge({ dueDays, coverableDays })` split a deduction:
a balance that covered it took it whole, a short one took what it held and left the rest on salary as
an `Approved for Payroll` decision, and an empty one refused. **None of that is true any more.** The
plan is `planLeaveBalanceCharge({ dueDays, balanceDays })` and it always answers the whole deduction
with `salaryDays: 0`, so the decision is always `Do Not Take Action` with `appliedValue: null`:
nothing reaches payroll.

`decisionAfterLeaveBalanceCharge(…)` was left exactly as it was. Its part-covered branch can no longer
be reached from the charge, and it is kept because Return to salary and the decision guard read the
same function; a row that was ALREADY cleared still charges and **stays `Do Not Take Action`**.

## The balance may go below zero — owner, 2026-12-09

He pressed the button on someone with nothing left and read *"The employee has no annual leave
balance left to take this from."* His words: *"in deductions module even if employee have no balance
make his balance negative if i chose this option"*.

**What changed**

| Before | Now |
| --- | --- |
| An empty balance refused the charge | It is charged; the balance reads below zero |
| A short balance took what it held, the rest stayed on salary | The whole deduction comes off the balance; nothing stays on salary |
| The dialog showed the balance before | It shows the balance before and after, and says so when the after is below zero |
| The Vacation Report floored Balance at 0 | Balance reads the negative figure |

The second row is a reading of his words, not a quote: he spoke of an EMPTY balance. A zero balance
charged in full while a part balance still split would have been two rules for one button, so the
split went with the refusal.

**The balance is read signed.** `calculateVacationPayment` floors `balanceBeforeDays` at 0,
which is right for pricing a request and wrong here: a second charge on someone already at −2 would
read 0 and the dialog would promise −1 when the truth is −3. `readLeaveBalance` therefore answers
`entitlementDays − usedPaidDays` off the same snapshot. `usedPaidDays` already carries a debt from an
earlier period, so someone overdrawn last year reads below zero before this charge is added.

**What still refuses.** A balance that cannot be WORKED OUT — no hire date to hang a period on, or a
ledger that could not be read — and a row already released to the employee. Until this change an
unreadable balance refused by accident (nothing coverable, so nothing charged). Now that everything is
charged, `chargeDeductionToLeaveBalance` gates on `balance.refusal` explicitly, before the database
call, and the dialog refuses on the same field.

**No migration.** `phx_deductions_charge_leave_balance` never held a balance floor: both of its
definitions (`20261009200000`, `20261009210000`) only compare the three figures the screen saw
against the row as it stands and insert. The floor lived in TypeScript alone.

**Where the negative figure shows, and where it does not**

- The dialog: "leaving −1.75 days" and a notice naming how many days the balance does not hold.
- The Vacation Report's Balance column: `buildEmployeeEligibilityRows` takes the signed figure, and
  only when it is below zero — a balance at or above zero is read exactly as before, and a row with no
  hire date stays "not worked out", never a negative number.
- The audit line: `balanceBeforeDays`, `balanceAfterDays`, `overdrawnDays`, and a summary that says
  how many of the days were below zero.
- **Not** the employee portal's "Annual leave left" tile: `requestableAnnualLeaveDays` floors at 0,
  because that tile answers "how many days may I take" and the answer is never a negative number.
- The employee's OWN row of the Vacation Report does show it — the same row that already shows the
  charge and the comment written for them. It is said in words, "2 days below zero", never
  "-2 days remaining": `annualBalanceLabel` in `src/lib/vacation/report-display.ts`, used by the
  card, the self view and the table.

Two existing assertions pinned the old floor and were changed with it, not worked around: a charge of
3 days against 1.25 accrued read 0 and reads −1.75, and 2.5 days spent across every pool against 1.25
read 0 and reads −1.25.

**How the debt is paid back.** Inside a leave period the entitlement accrues over it (a first-year
employee by completed month). Across periods, `getCarriedDaysFromPreviousPeriods` already carries
`max(0, debt + used − entitlement)` into the next period's used days for every request priced after
it — the mechanism existed before this change, for payroll's `defer_to_balance`.

**Two things this change does not do — stated, not hidden**

- ~~The Vacation Report's Balance column does not carry a debt from an EARLIER period.~~ **Closed
  the same day — see "A debt left at a rollover reaches the Balance column" below.**
- **The column is Entitlement − Used for every pool together**, not for the Deductions button alone.
  Anyone whose used days already exceeded the entitlement through the weekly attendance review or a
  payroll settlement now reads below zero where the column used to show 0. The row builder is handed
  one ledger with no source on it, so the two cannot be told apart there; it is the same fact shown
  truthfully. Measured on production the night it was written (9 Dec 2026): the whole ledger holds
  net days above zero for 12 people, 12.75 days — 12.25 of them from this button, 0.5 from one
  payroll settlement, none from the weekly review — and every one of those charges was capped at the
  balance when it was taken, so the 12 is a ceiling on who COULD read below zero the day this ships,
  not a count of who does.

## Several rows at once — owner, 2026-12-09

His words: *"make me able to multiple select and dedct from leave balanvce"*. The Deductions tab's
tick boxes already drove the bulk decision bar; the bar gained **Deduct from leave balance**.

It is the single button pressed once per ticked row — the same preview read and the same charge
route (`/api/admin/deductions/leave-balance`), one deduction per request — so the Super Admin gate,
the required comment, the released-row refusal and the database's "the figures moved, reload" check
apply to each row exactly as they do one at a time. There is no bulk route and no second set of rules.
`src/lib/deductions/leave-balance-bulk.ts` holds only what a list needs and one row never did:

- **Which ticked rows it can take** — `canBulkTakeFromLeaveBalance`: one of the four categories,
  counted in days, not released, not charged already. The button shows only when at least one ticked
  row passes, and the rest are left as they are and counted on screen.
- **One line per employee, with the balance carried across that person's rows** —
  `planBulkLeaveBalanceCharge`. Each row's preview is read on its own, so three ticked days for one
  person each answer "balance 1.25"; the confirmation would have promised 0.25 left three times when
  the truth is −1.75.
- **The order to save in** — one person's rows one after another, different people side by side.
  Each charge re-reads the balance and the database refuses a save whose figures moved, so two of
  one person's rows saved together refuse each other.

One comment is typed for the batch and every employee reads it on their own row. Only the rows that
were charged are un-ticked; a refused row stays ticked with the server's own words.

The comment is **required**: the table's own check constraint refuses a blank or whitespace-only one,
so a charge cannot exist without the words the employee will read.

### The payroll notice both buttons were dropping

Found by the money review of this change, before it was pushed. A charge clears the row for payroll
(`Do Not Take Action`). When the row was **Approved for Payroll** and that month's payroll step is
already confirmed, the salary figure is already on the sheet; the save answers with a sentence saying
the step must be re-opened and re-confirmed (`decisionNotices`, the same sentence a plain decision
shows). **Neither leave-balance save read it.** The single button called the route and threw the
answer away, and the new ticked-rows button would have done the same many rows per press — the day
off the leave balance AND still on the salary sheet, with nothing said.

It mattered less before this change, because only a charge the balance fully covered cleared the row.
Since 2026-12-09 **every** charge clears it, so every charge on an approved row in a confirmed month
can meet this.

What the screen does now:

- **The single button** keeps the sentence and prints it in amber on the charged row, and again on a
  row returned to salary. A row whose save came back with one stays on screen under **Hide decided**
  the way a decided row with a notice does (`handleLeaveBalanceChanged` adds it to `noticeIds`) —
  otherwise the charge would clear the row and the toggle would take the warning away with it.
- **The ticked-rows button** collects them and prints each one under the result line, by employee
  name.

Nothing is refused and no figure is changed by this: the sheet is corrected where it always was, by
re-opening the step in Automated Payroll. The screen only stops being silent about it.

### Known limits, left as they are

- **Someone who has left can be taken below zero.** The 2026-10-09 ruling stands — the charge is
  allowed and the screen says he has left — and a balance below zero for a leaver is a debt nobody can
  work off. Whether a leaver should be refused past zero is the owner's decision; nothing here decides
  it.
- **Return to salary** puts the balance back exactly, and the decision back to Pending at the full
  days — not to what it was before the charge, which is recorded nowhere.
- **The queue is keyed by HR id.** A re-hired person holding two ids could have two queues run side by
  side; the database refuses the second save as stale, so no wrong figure is written — one row reads
  "reload" and is pressed again.
- **A person's line spanning two leave periods** shows the first period's "before" figure for both.
  Display only; each row is charged against its own period.
- **Un-ticking a row while the batch runs** does not stop it. The batch works from the rows as they
  were when Confirm was pressed.
- The header comment of migration `20261009200000` still says the rest stays on salary. It is a
  comment; the function never held that rule, so no migration was needed.
- **A debt from an earlier leave period is counted from the rows the report already holds**, not
  from a fresh database read per person (see the next section). The two readers are the same days
  by construction and are pinned to agree in the suite. A request the viewer's own access scope
  leaves out of the report's set is not counted, for an earlier period exactly as for the current
  one — the limit Used has always had. HR and the Super Admin read every row.

## A debt left at a rollover reaches the Balance column — 2026-12-09

The gap the below-zero change left open, closed in its own PR the same day.

**What was wrong.** Request pricing has always carried an annual-leave debt across a leave-period
rollover: `calculatePaymentForRequest` adds `getCarriedDaysFromPreviousPeriods` to the period's used
days. The report's Balance column never read it. Someone left 2 days below zero when their leave
year ended read "21 days left" the next morning, and their next request was priced against 19 — two
answers for one person, on two screens.

**What the column shows now.** Entitlement − Used − the days still owed from earlier periods.

| | Before | Now |
| --- | --- | --- |
| Left 2 below zero last period, 3 days taken since | 18 left | 16 left |
| Left 25 below zero last period, nothing taken since | 21 left | 4 days below zero |
| No earlier period overdrawn | unchanged | unchanged |

- **Used does not move.** It stays the days taken in THIS period; a debt is not a day taken this
  year. The row carries it apart (`annualCarriedDebtDays`) and says it in a review flag —
  *"2 days owed from an earlier leave period"* (`carriedLeaveDebtLabel`) — which already reaches the
  table, both cards and the CSV. Without the line, Entitlement − Used stops adding up to Balance
  with nothing on the row to say why. "Owed", never "carried": carried leave reads as unused days
  brought forward, the opposite.
- **Below zero is said the way it already was** — `annualBalanceLabel`, "4 days below zero" — for
  HR's table and for the employee's own row.
- **The portal's "Annual leave left" tile keeps its floor.** `requestableAnnualLeaveDays` is
  unchanged: with a debt it reads what a request would actually be priced against, and never below 0.
- **The Deductions dialog already agreed.** `readLeaveBalance` reads the balance off the pricing
  snapshot, debt included, so the dialog's "before" and the report's Balance are now one figure.

**What the debt is — measured from the function, not assumed.** `getCarriedDaysFromPreviousPeriods`
walks every balance period from the hire date up to the current one (never more than 50), oldest
first, and folds `max(0, debt + used − entitlement)`:

- *used* is `approvedPaidDaysInPeriod` for the annual pool: approved annual AND emergency requests
  by start date, payroll's balance settlements (`balance`, `partial_balance`, `defer_to_balance`,
  not superseded), and every row of `attendance_annual_balance_charges` with no `source` filter —
  so **a leave-balance charge from the Deductions module counts**, and a return to salary (a
  negative row) nets it out;
- *entitlement* is the full figure a finished period earned — 15 for a first year, 21 after — not
  the month-by-month accrual. So a first-year employee who reads below zero in March does not
  necessarily carry a debt: only the days past 15 by the anniversary are carried;
- a later period that spends less than it earns pays the debt down before anything is "left".

**One copy of the arithmetic.** The walk costs three database reads per past period per person. A
request prices one person; the report prices everyone on it, on every load. So the dates and the
fold moved to `src/lib/vacation/calculations.ts` — `pastVacationBalancePeriods` and
`carriedVacationDays` — and both callers go through them: the pricing walk hands the fold each
period's days as read from the database, exactly as before; `buildEmployeeEligibilityRows` hands it
the same days counted from the request rows and the ledger rows it already holds for the current
period. Nothing about what a request is priced against changed.

**Measured on production the night it was written (9 Dec 2026, read-only).** 233 people have a hire
date; 48 have at least one finished leave period (22 of them active), 125 finished periods in all.
**Nobody holds a carried debt, and no finished period was ever overdrawn**, so no row moved the day
this shipped. Nobody's current period is past its full entitlement either; the nearest is exactly
at it (21 of 21). The first row that can move is whoever is past their full entitlement on their
next anniversary.

**No migration, and no money moves.** A display figure on the report, and the tile's ceiling.

## Up to three unused days move into the next leave year — 2026-12-31

The owner: *"by maximum 3 days are transferred from the previous leave balance"*, 2 left and 2 move, 5 left and 3 move.
Until then a leave year handed on a debt and nothing else: the new year opened with its own 21 whatever was left.

- **Which years.** Those that open on or after 31 December 2026 (*"from today on"*). Phoenix holds leave from January 2026,
  so what was left at the end of an earlier year is not known: that day 24 active people had an earlier leave year and
  every one of them read more than three days left, some with no leave on record at all. 21 of them are in a year that
  opened before it and receive nothing now; three opened a year that very day and receive three each.
- **The sum.** `carriedVacationDays` answers both: `{ debtDays, movedInDays }`, one of them always 0. Days that moved in are
  part of the year they are in, so they are spent there without a debt, and an unused one counts again towards that year's
  three. They never pile up past three.
- **Where it shows.** Inside the entitlement: "24 total", with "Includes 3 days from the leave year before" under it on the
  Vacation Report (table, card, the person's own panel, a CSV column) and on the Vacation Request page. It is not a review
  flag, because nothing is wrong with the row. Approval passes the same entitlement to the database, which works out paid
  and unpaid from it, so no migration was needed.
- **Days leave a year only once it has ended.** Next year's leave, asked for while this year is open, is priced on next
  year's own 21: the days left now can still be taken now, and counting them in both years paid them twice (5 left, 24
  asked for ahead and paid, then the 5 taken: 29 out of 26). Only a request past 21 days feels it, and one approved after
  the year turns is priced with them.
- **What stays behind** is not lost in law: Article 125 of Law 14 of 2025 has the employer settle the balance, or pay for it,
  at least every three years, and pay for what is left when somebody leaves. Phoenix does not keep that figure.
- **Fino** sends whoever asks to HR and says nothing about it (owner, the same night).

## A cleared row can be charged — and the trap inside that

**The button refused a cleared row, which was the second thing standing between it and the tab it was
asked for.** On 2026-10-09 the owner pressed it and read back *"This deduction is already cleared —
there is nothing to take from the leave balance."* Measured the same minute: **9 of the 16** live
September `unpaid_vacation` rows are `Do Not Take Action`, CN-0006's — the
first row on his screen — among them.

His ruling: **let it charge the balance anyway.** Clearing a row stopped the salary deduction; whether
the employee keeps the leave day as well is a separate decision he makes per row.

🔴 **The load-bearing half is the PART-covered case, and getting it wrong moves money.** The split
above would have turned the uncovered remainder into `Approved for Payroll` — quietly reinstating a
deduction he had already waived, on a row he only touched to spend leave. So
`decisionAfterLeaveBalanceCharge` takes `alreadyCleared`, and such a row stays cleared whatever the
balance could pay; the preview reports those days as `uncollectedDays`, never as `salaryDays`.

Two things the dialog now says out loud, because neither is guessable from the row:

- the row is already cleared, so the charge costs a leave day and saves no money;
- **Return to salary puts it back to Pending, not back to cleared.** The prior decision is not
  recorded anywhere, so the undo cannot restore it — he re-decides the row.

**The same change closed a gap in the other direction:** the preview now runs the released-line check
the charge runs, so the dialog can no longer offer a charge the save then refuses with *"withdraw it
first"*. The button is already hidden on a pushed row, so this is the server agreeing with the screen
rather than a visible change.

## The report had to show the balance go down — the third thing in the way

Minutes after the cleared-row fix shipped he asked for the last half of it: *"make the entitlments of the
peoplw qho got this decrease by number of days"*, then *"in vacation report"*.

The charged days were already counted. `buildEmployeeEligibilityRows` adds them to `usedPaidDays`, so the
Entitlements tab Used column and the bar moved. **The Balance column did not** — and that is the number the
screen leads with (*“N days remaining”*, and *“Annual leave left”* on an employee own view). Inside the first
six months `calculateVacationPayment` returns `defaultUnpaid`, whose `balanceBeforeDays` is a hard **0**,
because that is the right answer when pricing a REQUEST. So a first-six-months row showed
`Entitlement 1.25 · Used 1 · Balance 0` — internally inconsistent, and identical to the row before the charge.
Since every live charge is on someone inside that window, the whole feature was invisible on screen.

**One figure changes, for EVERY row in that cohort.** Whenever the snapshot says `first_six_months` the
entitlement row reads the accrued balance off that snapshot — `roundDays(max(0, entitlementDays -
usedPaidDays))`, the annual path's own arithmetic on the two fields it already carries. Nothing else on
the row moves, and 🔴 **`allowFirstSixMonths` stays opt-in to the Deductions balance read ALONE**: an
earlier draft called the calculator a second time with a copy of the same six arguments, which left two
argument lists to keep in lockstep and put the flag in `vacation/service.ts`, where no leave request may
ever reach it. `tests/deductions-leave-balance.test.ts` refuses the string in that file outright.

🔴 **The first draft overrode it only for someone who ALREADY had a charge, and that moved the number the
wrong way.** An uncharged joiner stayed on `Balance 0` while a charged one read `0.25`, so pressing
*Deduct from leave balance* made the Balance column RISE from 0, and the colleague who had spent nothing
read poorer than the one who had spent a day. `Entitlement - Used` added up only on charged rows. Carrying
the accrued balance on every first-six-months row fixes both: `1.25` becomes `0.25` when a day is charged,
which is the decrease he asked to see, and two rows can be read side by side.

🔴 **What must NOT move with it, and is pinned separately:** `eligibilityStatus`, `daysUntilEligibility`,
`eligibleForAnnualPaidLeave` and `reviewFlags` all stay on the UNOVERRIDDEN snapshot. Passing the override
into the status would turn the badge from **First 6 months** to **Eligible** and drop the countdown — telling
HR that a joiner may take paid annual leave, which is the one thing the six-month rule exists to prevent.
An uncharged first-six-months row is left exactly as it was, so the only rows that move are the people he
charged.

🔴 **And Used has to count EVERY annual-balance pool, or the new figure overstates.**
`approvedPaidDaysInPeriod` — what prices a request — is `requestDays + balanceSettledDaysInPeriod +
attendanceChargedDaysInPeriod`, and that last one reads `attendance_annual_balance_charges` with **no
`source` filter**, so it counts the weekly attendance review's charges beside the deductions ones. The
Entitlements tab was handed `listLeaveBalanceChargesForEmployees` — the `source = 'deductions'` fold alone
— so a joiner who had accrued 1.25 days, been charged 1 by the weekly review and 0.25 by a deduction read
**Balance 1.00** on the report while `calculatePaymentForRequest` answered **0**. While the column was a
flat 0 for the cohort that gap was invisible; making it the headline figure made it a wrong headline.
`annualBalanceLedgerDays()` reads both pools in one pair of queries, with no `source` filter and no
employee filter (the ledger carries the same HR_ID case drift the per-employee readers use `ilike` for, so
the row builder matches on `hrIdsMatch`), and refuses a read past 20,000 rows rather than truncate it into
an understated balance.

🔴 **A FAILED ledger read is said on the tab.** Falling back to no rows leaves Used and Balance reading as
though nothing had been spent — the exact screen this feature exists to remove — and the charges section's
own banner is somewhere else entirely. `balanceChargesUnavailable` puts **“Balance charges could not be
read”** in every row's review flags instead.

🔴 **The accrued figure itself had to be right first.** `calculateMonthlyAccruedEntitlement` counted
month-BOUNDARY crossings: `(y2-y1)*12 + (m2-m1)` made 30 Sep → 01 Oct a whole month, so a joiner carried
1.25 days after ONE day of service while one hired on the 1st carried 0 after thirty. It counts COMPLETED
months now — the month lands when the hire day-of-month comes round, and on the last day of a shorter
month when it cannot (31 Jan completes 28 Feb) — which is the rule the module memory (now `.claude/rules/leave-balance.md`) always
stated. Date-string arithmetic, because parsing to `Date` and reading `getMonth()` puts a UTC midnight
into Cairo's own day.

🔴 **The employee's own portal tile must NOT read that figure, and that is the other half of the fix.**
`getEmployeeAnnualLeaveBalanceDays` feeds `leaveDaysRemaining`, rendered as **“Annual leave left — N days”**
on the portal home and the Medical Rep command center. The accrued balance is the right answer for HR on the
report and the WRONG answer for the rep: the six-month rule still refuses every paid request —
`calculatePaymentForRequest` is never passed `allowFirstSixMonths` — and the tile links straight to the
request screen, which prices that day unpaid and shows **First 6 months**. Nothing in
`src/components/employee-portal` renders an eligibility caption beside the tile, so there is no second
figure there to make the first one honest. `requestableAnnualLeaveDays(row)` answers `row.annualBalanceDays`
only once `eligibleForAnnualPaidLeave` is true and `0` before that — which is what the tile read before this
feature existed. For an eligible employee the two figures are one number, so nothing moves for them.

Section 7 of `tests/deductions-leave-balance.test.ts` and section 2 of
`tests/portal-home-annual-leave-left.test.ts`. Each break was run and the named assertion watched firing:

| Break | What fired |
| --- | --- |
| override only the rows that already have a charge (the first draft) | *an uncharged first-six-months row shows what it has accrued, not a flat 0* |
| `requestableAnnualLeaveDays` hands the report figure to the tile | *a day the request flow refuses is not a day left* |
| the portal returns the row's Balance column straight | *must return the row's REQUESTABLE balance … never the raw entitlement* |
| the accrual counts month boundaries again | *one day of service has completed no month* |
| the charges read filters by `source` again | *the charges read must NOT filter by source* |
| the settlement pool is dropped | *every row comes back; the row builder nets and periods them* |
| the failed-read flag is removed | *a failed ledger read must be visible on the Entitlements row* |
| the override is called a second time | *the vacation service must never turn the override on for itself* |
| price the override as if nothing had accrued | *the charged day must come off the balance the Vacation Report shows* |
| let the override reach `eligibilityStatus` | *the override must not make him look eligible* |

## One ledger, no function redefined — the load-bearing design choice

The days are inserted into **`attendance_annual_balance_charges`**, the same insert-only ledger the
weekly review already charges to, with `source = 'deductions'` and `deduction_candidate_id` set.

Every annual-balance reader sums that table's `days`, so all four count a deductions charge with **no
redefinition at all**. Each was read to confirm it before the migration was written:

| Reader | Where |
| --- | --- |
| `attendanceChargedDaysInPeriod` | TypeScript |
| `phx_attendance_balance_inputs` | SQL function |
| `phx_attendance_settle_digest_line` | SQL function |
| `phx_apply_vacation_paid_approval` | SQL function |

The fourth, `phx_apply_vacation_paid_approval`, was redefined on 31 December 2026 for the days it did
**not** count: see "The approval counts what the price counted" below.

A **return** is not an edit or a delete — the ledger is immutable. It is a mirroring **negative** row
carrying `reverses_charge_id`, which nets itself out of every one of those readers.

`buildEmployeeEligibilityRows({ balanceCharges })` adds the charged days to `usedPaidDays`, so the
Entitlements tab and the portal tile agree with the Vacation Report.

## The approval counts what the price counted — 2026-12-31

A leave request is priced in `calculatePaymentForRequest`. Its final approval does not reuse that price:
`phx_apply_vacation_paid_approval` works paid and unpaid out again under a per-person lock, so two
approvals at the same moment cannot both spend the same days. Until 31 December 2026 the function counted
one HR ID's approved requests and leave-balance charges. The price also counted:

| Days | Counted by the price | Counted by the approval, before |
| --- | --- | --- |
| settled from the balance by payroll (`payroll_copilot_vacation_settlements`, live rows) | yes | no |
| spent under the person's earlier HR record, all three ways | yes | no |
| owed from an earlier leave year | yes | no |

So someone who owed 2 days, had used 17 of 21 and asked for 4 was priced 2 paid and 2 unpaid, and approved
as 4 paid.

**What it cost: nothing.** Read only on production on 31 December 2026: the 744 approved annual and
emergency requests that reach the paid split were replayed in the order they were decided, with every way of
spending a day. None was paid differently from what it should have been. The missing days were on 22
approvals of three people (B-155, B-185 and CN-0013), all far inside their balance. CN-0013's requests of 9
and 23 December are the plain trace: approved with 0.5 and 1.5 days used, where the price counted 10 and 11.
Nobody holds a carried debt. No paid or unpaid day was changed. Those two requests' shown figures were corrected
the same day on the owner's word (used 10 and 11, left 10 and 9.5), with the old ones in `audit_logs`;
`used_paid_days` and the two balance columns on a request are display figures.

**The fix** (`20261231035154_leave_approval_counts_every_spent_day.sql`):

- the function sums all three pools, under the person's own HR ID and every earlier one the service sends,
  and takes the lock of each, always in the same order;
- the debt is **sent, not recomputed**. How one year hands a debt, or up to three unused days, to the next is
  `carriedVacationDays` and nothing else, and a copy in SQL would be a second one. What the function does
  check is the days that sum was made from: the service sends their total and the first day they cover
  (`pastLeaveYears`), the function adds the same days up again under the lock, and an approval priced from
  days that have moved is refused with a 409 and priced again on the next press. The two totals are compared
  at 3 decimals, the ledger's own: at 2, a past charge typed as 0.285 day would have refused that person's
  every approval (risk review, before it was applied);
- the wrapper's four new arguments have defaults, so the server already running kept working between the
  migration and the deploy. The inner function has none.

Two writers still do not take the per-person lock, before this change and after it: a payroll settlement
(`settlement-slot.ts`) and an admin's own create or edit of a request. One landing in the same instant as an
approval is not seen by it.

**The manager's Vacation Report** had the same gap for a re-hired person. Its Used and Balance were summed from
the requests the viewer may open, and an earlier record has left and may have reported to someone else, so a
manager read more days left than the next request is priced on. The sum now reads `balanceHrIds`: everyone
who can have a row, and their earlier records. Which requests are listed has not moved. A charged leaver's row
had the same gap for his own requests and reads right now too. The Super Admin's report was always right.

**Proof.** The real SQL, in a throwaway Postgres holding production's table definitions and the live function
(same `md5(prosrc)`): six cases, 4 paid before and 2 paid with 2 unpaid after, and a charge written under the
earlier record while an approval was running, which the approval waited for and counted. In the suite:
`tests/hr-decisions-rollback-and-race.test.ts` (c) runs the price and the approval on one set of days, and
`tests/deductions-leave-balance.test.ts` §13 runs the report as a District Manager. Six breaks, each caught:
the earlier record, the debt, the past days and their first day not sent; the report reading or keeping only
the requests he may open.

## Same-day leave sent from 11:00 is unpaid — 2026-12-31

A one-day Annual request for today is filed as Emergency. The owner's rule: a full day or a morning asked for
from 11:00 Cairo time is unpaid; an afternoon can be asked for at any hour. It was 10:00 until that day, and it
did not hold: the request was marked unpaid when it was sent, with no reason stored, and the final approval
priced it again without looking at the hour. Of 92 such requests, 67 had been approved as paid, 22 were unpaid
because the person was inside the first six months, and 3 were rejected. Nothing already approved was changed.

| Moment | What decides |
| --- | --- |
| it is sent | `emergencySentLate`, by the server's clock: `EMERGENCY_CUTOFF_HOUR` and the day |
| the final approval | the stored reason, `late_emergency`: `pricedAsLateEmergency` again, and no paid approval |
| an admin edits it | stays late, unless the day, the type or the half changes; adding days to it is refused, because priced together they would all be unpaid |
| it is returned and sent back | the hour that morning was first asked for, so a request returned at noon is not made late by it; one already late stays late |
| Deductions | `late_emergency` is read under Unpaid Vacation, with its own words, and waits for a decision like any other |

- **Why the reason is stored.** Deductions finds unpaid leave by its reason. A day marked unpaid with none came
  off neither the balance nor the salary.
- **Someone inside the first six months** keeps that reason: they had no paid leave to lose.
- **Both forms say it before the request is sent.** The web form judged the request as Annual, the type the person
  picked, and so had never warned anyone.
- A request written offline is judged when it reaches the server, and the form says so.
- **Today together with later days** is Annual leave, which has no hour, so adding tomorrow, even a Friday, paid a
  day that alone is unpaid. From 11:00 it is refused, on both forms and in the service, with what to do instead:
  today as its own request, the later days as another (`lateTodayWithLaterDays`; the owner, the same day: "Send
  today separately"). Two such requests had been sent in 2026.
- Not covered: leave an administrator records for someone is not judged by the hour.
- `20261231044609_late_emergency_leave_is_unpaid.sql` lets the column hold the new reason, before the deploy.

## The guard that keeps salary and leave from both holding the same day

`recordDecision` refuses a CRM or half-day candidate that already has a live leave-balance charge
unless it is called with `viaLeaveBalance: true`, and says so in words: *"this deduction is taken
from the employee's annual leave balance. Press Return to salary first, then decide it."* The same row
is also excluded from the bulk-select tick list, so a select-all cannot fail the whole batch on it.

`chargeDeductionToLeaveBalance` writes the ledger row first and then records the decision; if that
decision write fails it immediately calls the return RPC, so the two can never both hold the day.

## The migration, and one real ordering hazard

`supabase/migrations/20261009200000_deductions_leave_balance_charges.sql` — **already applied to
staging and production** over `scripts/apply-sql-file.mjs`, each proved with a rolled-back
transaction: charge 1 day → balance `1.000`; a second charge on the same day refused with `40001`; a
blank comment refused with `22023`; return → `0.000`; production `rows_after_test = 0`.

It adds `source`, `deduction_candidate_id` and `comment`, makes `digest_line_id` and `settlement_id`
nullable, replaces `days_check` with a three-branch constraint (weekly-review charge · deductions
charge · reversal), narrows the employee-day unique index to
`where days > 0 and source = 'weekly_review'`, and adds the two `security definer` RPCs
`phx_deductions_charge_leave_balance` and `phx_deductions_return_leave_balance`, revoked from
public/anon/authenticated and granted to `service_role` only.

🔴 **Ordering hazard, stated in the migration header too:** production does not have dispute-center
section 7. If `20261009120000_dispute_center.sql` is applied **after** this file, it replaces
`days_check` with its own two-branch version and a deductions charge would then be refused.

## Someone who has left: said, never refused

The production read on 2026-10-09 showed what the button could not say. Of the sixteen September
Unpaid Vacation rows, **three belonged to people who had already left** — last working days 17 Sep,
30 Sep and 04 Oct — and two of them were being offered **5** and **1.25** days of annual balance with
`refusal: NONE` and nothing on screen to mark them apart from a row for someone still working.

Put to the owner as a choice, his answer was **"Allow it, but say he has left"**. So nothing is
refused:

- `loadEmployeeForCharge` keeps **no employment-status filter** — a deduction raised while someone
  was still working stays his to take from the balance.
- The preview carries `employeeHasLeft` and `lastWorkingDate` on **both** of its return paths.
- The dialog prints the day he stopped working, says the charge still goes through, and says why it
  is worth knowing: it spends a balance the **final settlement may already have paid out**, and the
  **Vacation Report cannot show it** — the Entitlements tab lists active employees, so a leaver has
  no row there to carry the charge.
- Nothing is disabled by it. The confirm button's `disabled` still reads `preview.refusal`, and
  `assertChargeable` and `refusalText` never mention leaving.

**"Has left" has one vocabulary in this repo** — `hasDepartedEmployment` over
`DEPARTED_EMPLOYMENT_STATUSES` (`resigned`, `terminated`, `not_renewed`) in
`src/lib/auth/session-lifecycle.ts`. Deliberately **not** the complement of `active`: production
carries 116 active, 73 resigned, 15 `historical_payroll_record`, 3 `declined_offer`, 3 terminated
and 2 `system_placeholder`, and a `!== "active"` test would hang the notice on the twenty rows the
owner never meant by it.

### The dead branch this nearly shipped with

The notice belongs beside **Return to salary** as much as beside the charge — a leaver is exactly
when returning a charge to salary wants a second look. But an already-charged row **never opens the
dialog**, and `preview` is only filled by `openDialog`, so `preview?.employeeHasLeft` there would
have been `null` for ever: a branch that reads correctly, renders nothing, and cannot be told from
"nobody has left". That row now reads its own preview once, in an effect keyed on the row, and the
suite pins the ordering so the branch cannot go dead again.

### And the formatter the first attempt shipped

The notice first printed the last working day with its own
`new Intl.DateTimeFormat("en-GB", { month: "short" })`. The required `validate` job refused it:
in a **client** component that asks the reader's own ICU build for an en-GB month abbreviation, CLDR 42
changed `Sep` to `Sept`, so anyone on an older browser gets React hydration error **#418** — and
only in September, which is exactly when a September deduction is being charged. This file already
owned the right implementation of a date-only column, `hireDateLabel` (Y/M/D parts, UTC, through
`stableEnGbFormatter`), so the notice uses that and never a formatter of its own.

## The charged leavers reach the Entitlements tab

Owner, 2026-10-09, straight after the notice shipped: **"show the charged leavers on the vacation
report entitlements tab"** — the gap the dialog could only describe.

The tab was built from `getEmployeeDirectoryRows()`, the active directory, so a day charged against
someone who had left came off a balance that appeared on **no screen at all**. `loadVacationReportData`
now adds exactly the leavers whose balance was actually spent:

- a **second, wider** directory read, `getEmployeeDirectoryRows({ includeInactive: true })`, put
  through the same `filterVacationEmployeesForAccess` so a manager can only ever see their own;
- kept only when `hasDepartedEmployment` says they left — **not** the complement of `active`, which
  would drag in production's 15 `historical_payroll_record` and 2 `system_placeholder` rows;
- and only when their **NET** annual-balance days are **above zero inside their own current balance
  period** — the same window the Used and Balance columns count.

Both halves of that last rule earn their place. **Net**, because returning a charge to salary writes a
negative ledger row that nets it out, and a leaver whose charge was given back is not a charged
leaver — otherwise one undone click would leave a row there for ever. **Inside their own period**,
because the period moves with today: without it the row would eventually show a departed person with
Used 0 and a full, untouched entitlement, which is worse than not showing them at all.

### What was deliberately left alone

- **`visibleEmployeeHrIds` still comes from the ACTIVE list.** That set decides which *requests* a
  viewer may see. Widening it would hand managers rows nobody asked to show them.
- **The summary still counts the active workforce only** — its first figure is literally
  `activeEmployees`, and moving a headcount he reads every month to surface a few leaver rows is not
  a trade worth making.
- **No new column.** The row says it through `reviewFlags`, the one channel that already reaches all
  four renderings: the desktop table, the mobile card, the self-only card and the CSV export.

### One thing the charges section was also dropping

`listLeaveBalanceChargesForEmployees` was called with the **active** ids, so a leaver's charge never
appeared in the charges section either — and the name lookup beside it would have said
*"Name unavailable"*, against the standing rule of names, never ids. Both now read the wider list.
That read folds every deduction row and filters in memory, so a longer list of ids costs nothing.

### The guard that had to be re-aimed, not removed

`tests/workforce-hierarchy-continuity.test.ts` pinned the builder's argument as the literal
`employees: visibleEmployees`, under the heading *"entitlements must be built only from scoped
visible employees"*, and turned `validate` red the first time this shipped.

The invariant is **scoped**, not that one identifier — and scoping still holds: the leaver list
comes from a second read put through the same `filterVacationEmployeesForAccess`, so a manager
still sees only their own people. So the assertion was re-aimed rather than relaxed, with three
more beside it: the wider read must pass the access filter, the leavers must be taken from **that**
list, and an unfiltered directory read may never reach the builder. Breaking either of the new
conditions — a raw directory read for the leavers, or dropping the access filter — fires its own
assertion, so the guard has more teeth than before, not fewer.

### The date

`Left the company on 17 Sept 2026` — through `stableEnGbFormatter` in UTC, from the date's own Y/M/D
parts. **"Sept", not "Sep"**, is the point of that formatter: it pins the CLDR 42 spelling for every
reader instead of asking each browser's own ICU build, which is the React #418 trap the charge
dialog hit an hour earlier.

### The summary is NOT restated — his own decision

Asked on 2026-10-09 whether the Entitlements **summary** at the top of the tab should start counting
the charged leavers it now shows rows for, he answered: **"keep the entitlements summary counting
active employees only"**.

So the tab carries two different populations on purpose, and that is correct rather than a drift:

- the **rows** include a departed person whose net annual-balance days inside their own current
  period are above zero, because those days are the thing a charge took;
- the **summary** counts `activeEmployees` only, because it is a headcount he reads every month and
  a few leaver rows are not worth moving it.

Widening the filter "for completeness" is the one change he was asked about and declined. Pinned by
section 9(e) of `tests/deductions-leave-balance.test.ts`.

### The charges section says it as well

Owner, 2026-10-09: **"say in the charges section that the person has left"**. That section is the one
place the charge itself is listed, with the comment the employee reads — and a day taken from a
leaver's balance is exactly the case where the final settlement may already have paid that balance
out. So the row names the person, then says they have gone:

- `employeeHasLeft` and `lastWorkingDate` come from the **same directory row the name comes from**,
  through `hasDepartedEmployment` — never the complement of `active`;
- printed **beside the name**, because that is what it is about;
- and **never in the self view**: a leaver cannot sign in anyway, and "you have left the company" is
  not something to print in somebody's own report.

The date is ISO, like the work date beside it. This section prints its date-only columns raw, and a
second format here would be the one place the two disagreed.

## Proof

`tests/deductions-leave-balance.test.ts`, registered in `tests/run-tests.ts`. Section 5 covers the
override, and each of its headline assertions was proven by breaking the fix and watching that
assertion — and only that one — fire:

| Break | What fired |
| --- | --- |
| drop `allowFirstSixMonths: true` from the deductions balance read | *the leave-balance read must ask for the accrued days* |
| make the gate ignore the flag | *the override must price the day instead of refusing it* |
| make the gate never apply (the override leaks) | *Requests before six months should be unpaid* — in `vacation-calculations.test.ts`, the suite that already owned that rule |

Section 8 covers the leaver notice, proven the same way — five breaks, five headline assertions,
each firing on its own:

| Break | What fired |
| --- | --- |
| decide "has left" from the complement of `active` | *and must decide it from the employee row's employment_status through that helper* |
| refuse the charge for a leaver instead of saying so | *a leaver must never throw* |
| drop the notice from the already-charged view | *it belongs in the charge dialog AND beside Return to salary on an already-charged row* |
| drop the charged row's own preview read | *and it must be an effect keyed on the row, not a fetch on every render* |
| gate Return to salary on it | *the notice must never gate a button* |

The override needs **no migration**: `phx_deductions_charge_leave_balance` re-checks the three figures
a concurrent writer could move, and has never held a six-month rule of its own.

### The 2026-12-09 change — what was proven, and what was not

Section 10 of `tests/deductions-leave-balance.test.ts` covers the balance below zero; the ticked-rows
button is covered in `tests/deductions-bulk-decide.test.ts`.

The ticked-rows plan, each break made on its own, run, and restored from a copy:

| Break | What fired |
| --- | --- |
| one line per row, so no balance is carried across a person's rows | *three rows for one person are ONE line, matched whatever the HR id's case* |
| one queue per row, so a person's rows are saved side by side | *one queue per employee, in the order shown — never two of one person's rows side by side* |
| offer a released row to the button | *a released deduction is withdrawn first* |
| send a row the server would refuse | *three rows for one person are ONE line…* (the refused row became a third line) |
| let the save go without the comment check | *the comment is what each employee reads — a bulk charge must not be sent without one* |

Section 10's source pins were read against the charge service and the screen as they stood before
the change: 11 of them fire there and none on the new code — the two refusals gone, the signed read,
the explicit `balance.refusal` gate ahead of the ledger write, the dialog refusing on the same field,
and the below-zero notice.

The balance below zero, the same way — six breaks, each firing its own assertion, the suite run alone
after every one and passing again once restored:

| Break | What fired |
| --- | --- |
| the Vacation Report floors the balance at 0 again | `0 !== -1.75` on the row charged past its accrual |
| the portal tile reads the balance without its floor | *what the employee may REQUEST is never a negative number* |
| the plan takes only what the balance holds (the old split) | *a short balance is charged the whole deduction and goes below zero — nothing stays on salary* |
| the charge reads the balance through a floor | *the balance must be read signed off the snapshot, never through a floor* |
| the charge no longer refuses on `balance.refusal` | *the charge must refuse on the read's own refusal — an unreadable balance is never charged blind* |
| a balance below zero printed as a bare number | `annualBalanceLabel(-2, "remaining")` no longer answered "2 days below zero" |

The payroll notice, the same way — three breaks, three assertions, both suites passing once restored:

| Break | What fired |
| --- | --- |
| the single button no longer keeps the save's notice | *the single button must read the payroll notices its save came back with* |
| a row with a notice is not kept on screen | *a charged row with a notice must stay on screen under Hide decided, as a decided one does* |
| the ticked-rows save drops the notices | *a bulk leave-balance charge must read each save's payroll notices and say them by name* |

These three are pins on the screen's source, not a click: they prove the sentence is read and
printed, not how it looks.

Both suites were run alone on the laptop (about 167 MB each), not through the whole suite: the test
machine was off the network that night. The whole suite's verdict is the pull request's own CI.

**Not seen in a browser before the pull request was opened.** The page server was the same machine,
and the laptop was under its free-memory line, so neither the single dialog nor the ticked-rows panel
was looked at on screen at desktop or 375px.

### The carried debt, 2026-12-09 — what was proven, and what was not

Section 11 of `tests/deductions-leave-balance.test.ts`. The report row and the pricing walk are
handed ONE set of days — the row builder its in-memory rows, `getCarriedDaysFromPreviousPeriods`
the same days through the shared in-memory PostgREST (`tests/support/postgrest-stand-in.ts`) — and
are pinned to answer the same debt for three people: 2 (one overdrawn year), 10 (every pool, three
periods) and 2 (a debt partly paid down).

Seven breaks, each made on its own, the suite run alone after it, and the file restored from a copy:

| Break | What fired |
| --- | --- |
| the Balance reads the new period's own figure again | *a debt left at the rollover comes off the new period's balance: 21 − 3 used − 2 owed, never the period's own 18* |
| the row no longer says the debt | *and the row says so, or Entitlement − Used stops adding up to Balance with nothing to explain it* |
| Used swallows the debt | *Used stays the days taken in THIS period — a debt is not a day taken this year* |
| the portal tile loses its floor | *what the employee may REQUEST is never a negative number* (section 10's, which runs first) |
| a finished first year is given the standard 21 | *the hand-computed debt, from the pricing walk* |
| the debt is not floored at zero between periods | `78 !== 21` on an earlier section's Balance: unused days of finished years came back as leave |
| the service keeps a debt step of its own | *the debt step lives in calculations.ts alone — a copy in the service is how the two figures come apart* |

The suite passes again once each is restored. It was run alone on the laptop, the test machine
being off the network; the whole suite, the typecheck and the lint are the pull request's own CI.

**Not seen in a browser.** No page server was started (the laptop's own rule that night), so the
column and the new line under it were not looked at on screen at desktop or 375px. The figure goes
through `annualBalanceLabel` and the line through `reviewFlags`, both of which the table, the two
cards and the CSV already print; no component changed.

**Module memory.** The rule took `time-off`'s injected pointer past its 4,000-byte margin, so the
leave-balance family — how the balance is worked out, charged and shown — moved, word for word, to
`.claude/rules/leave-balance.md`. `time-off` keeps every glob it had.
