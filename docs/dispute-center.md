# The Dispute Center

One screen over the three dispute modules, for both sides — built 9 October 2026 on the owner's
instruction. The hooks live in `.claude/rules/payroll.md` and `.claude/rules/time-off.md`; this is
the account behind them.

## What he asked for

> "in the deductions and calendar disputes, I want to add in both modules an AI assist that works
> exactly as you work in here. He tell me what happened in details so he can make me able to detect
> any fraud… and be able to reply on any question first without re-getting back to any data but he
> must be accurate hundred percent… I want the both dispute modules to be able to approve, reject,
> decide, open a conversation, wait for their conversation, upload a picture in both and everything
> is saved nothing disappears… dispute closed dispute open but never disappeared from me or the
> employee side… And something you are forgetting, the weekly digest disputes."

His answers to the six questions that followed, each asked as multiple choice:

| Question | His answer |
| --- | --- |
| Who gets the case briefing? | **Only me** — Super Admin, nobody else |
| How does a decided case reopen? | **The employee asks, the reviewer reopens** |
| How long does a case wait for a reply? | **Wait, no deadline** |
| What outcomes does a deduction dispute have? | **Accept / Reject / Reduce** |
| A dispute won after its month was published and PAID? | **Reopen anyway** — "احتمال رد خصم الشهر القادم" |
| Where does the money come back? | **"in additions , other"** — next month's Additions → Other Additions |

## The three modules it covers

| Kind | The record it argues with | Its reviewer | Its own screen |
| --- | --- | --- | --- |
| `calendar` | a day in the Private Calendar | Super Admin only | `/admin/private-calendar-disputes` |
| `deduction` | a deduction on (or bound for) a payslip | Super Admin decides; CEO, Finance Manager and HR Operations read | `/admin/deductions?tab=disputes` |
| `digest` | a flagged day in the weekly attendance review | Super Admin and the named reviewers | `/attendance/disputes` |

Each module keeps its own record, its own decision and its own audience rule. The Dispute Center is
a second surface over all three — `/admin/disputes` for a reviewer, `/employee-portals/disputes` for
the employee — not a replacement: the three live queues stay, and every notification link already in
the wild still lands where it did. What the Center adds is the thing none of them had: a **decided**
case is still readable, by both sides, for ever.

Since 7 November 2026 the two module inboxes also DECIDE, not only reply (owner: "today I do not
have the option except reply"). The deductions Disputes tab shows the Dispute Center's own decision
panel on every card — the same case, the same route, the same accept / reduce / reject and reopen —
so what the money becomes is still decided in one place. The calendar inbox shows Accept and Reject
on every card instead of behind a "Review" button.

**A decision answers a dispute** (owner, 9 December 2026: "in deduction disputes I responded and is
still appearing the dispute"). He had rejected a dispute from the card; accept, reduce and reject
write a `dispute_case_events` row and no line in the conversation, and both the tab's "Waiting for
reply" and the Deduction Disputes sidebar badge read the conversation alone — "the newest line came
from the employee's side". So a rejected dispute stayed waiting on both, for ever. Read on production
that night with the tab's own list: two disputes listed, both called waiting, both already rejected
(CN-0015's November unpaid vacation, rejected 01:58 Cairo that night; AI-0007's October one,
rejected 22 November), and a badge of 1. With the fix the same read gives none waiting and a badge
of 0.

The one rule is `deductionDisputeAwaitsHr` (`src/lib/deductions/dispute-waiting.ts`), asked by the tab
in the browser and by `countOpenDeductionsDisputes` on the server: a dispute waits when its newest line
is the employee's **and** that line is newer than a decision that still stands. "Still stands" is
`settledAtByEvents` (`state.ts`) — the newest decision, or a reopen request declined after it; nothing
while the case is reopened, while a reopen request waits for its answer, or while a half-finished
decision is on it. So an employee who writes again after the decision is waiting again. The thread
carries that time as `settledAt`, read by the light `listCaseSettledAt` (kind and time of each event,
no names, no notes).

The tab opens on the waiting view alone — before, it fell back to "All" whenever nothing was waiting,
which put a decided dispute in front of him again. Nothing is dropped: a decided dispute that is not
cleared stays listed under Answered, marked **Decided**, and a card decided in the visit stays on
screen until a view button is pressed, so the sentence the decision returned can be read. Pinned by
`tests/deductions-dispute-threads.test.ts`, section 7.

## Nothing is stored that can go stale

The state — waiting on the reviewer, waiting on the employee, reopen requested, decided — is
**derived** from the conversation and the events every time it is read
(`src/lib/dispute-center/state.ts`). That is deliberate: the three old screens disagreed about
whether a dispute was open because each kept its own flag. Nothing expires and nothing closes itself
(his "wait, no deadline"), so a case always names a person, never a clock.

`dispute_case_events` is append-only and carries every decision, reopen request, grant, decline and
refund movement with its actor and its note. A case's history is readable even where the module's own
row has been overwritten.

## The decision, per kind

- **Calendar** — accept (the correction is shown on the day) or reject.
- **Weekly review** — uphold (the day is not deducted) or reject (it is, by the method the employee
  chose). A SECOND decision is a **revision**: the settlement row is immutable, so
  `phx_attendance_revise_digest_dispute` moves the LINE and reverses the leave charge in one
  transaction, and for a dispute outcome the line becomes the truth
  (`effectiveSettlement`, `src/lib/attendance/digest-rules.ts`). The month-end bridge and the
  Deductions module's own "was this day already cleared?" guard both read through it — the hole this
  closes is a day upheld, then reopened and rejected, still being treated as upheld by payroll.
- **Deduction** — **accept** cancels it (Do Not Take Action), **reject** keeps it, **reduce** charges
  the days he types. A line already on a payslip is **withdrawn first** and then re-decided in the
  same click, because `recordDecision` refuses a candidate locked by a publication. The figure is
  always re-derived server-side from what the database holds; the browser never does payroll
  arithmetic.

## Disputing before the money is taken (13 November 2026)

> "make the employee able to dispute in the deduction module and if approved the dispute fix his
> deduction and calendar and deduct if reject then detect"

Until this date an employee could only reply on a deduction already pushed to the payslip (his
ruling of 9 October). Two things had moved under that rule: the push gate was retired on 7 October,
so an "Approved for Payroll" deduction is charged whether or not it was pushed — and could not be
argued with — and his new words put the dispute before the money. Now:

- **Who may dispute** — any deduction the employee sees except a cleared one ("Do Not Take Action").
  One rule, `deductionOpenForDispute` (`src/lib/deductions/dispute-open.ts`), asked by the server
  gate (`addDeductionsComment`, `addDeductionsReply`), the portal row and the HR inbox. The portal box
  reads "Dispute this deduction" and tells him what each outcome does.
- **The HR inbox** lists a disputed deduction with no pushed line too, with a line built from the
  candidate (`unpublishedDisputeLine`); an undecided one reads "Not decided yet — rejecting the
  dispute deducts it".
- **Reject on an undecided deduction** records "Approved for Payroll" at what was detected and pushes
  it (`decideDeductionDispute`). Leaving it Pending would charge nothing, so "the deduction stands"
  would have been a sentence, not a figure. **Reduce** on one is capped by the detected figure.
- **Accept fixes the calendar** — every day of a deduction whose dispute stands accepted (newest
  `decided` event is an accept, no reopen since) AND whose decision still reads Do Not Take Action
  becomes the same ✓ Verified entry an accepted whole-day review request makes, which clears the
  day's "No Activity Recorded" finding (`src/lib/dispute-center/accepted-deduction-days.ts`, fed into
  `buildAcceptedCorrectionItems`). It is display only and read best-effort; it is NOT a deduction
  source — the accepted candidate itself is what stops the charge. A reduce verifies no day (it names
  none), a reject verifies nothing.

Pinned by `tests/deduction-dispute-outcome.test.ts`.

## Disputing a released daily deduction (13 November 2026)

> "IN DEDUCTION MODULE IN EMPLOYEE PORTAL NO DISPUTE OR COMMENT BUTTON"

The employee's Deductions page lists the daily deductions the Super Admin released during the month
above the monthly ledger, and those lines had no Dispute box. On 13 November seven employees held a
released line and four of them had nothing on the monthly ledger, so the release email sent them to
a page where they could not argue with the amount. Asked what accepting such a dispute should do, he
chose **"Withdraw + never charge"**.

- **The box** sits under every released line ("Dispute this deduction"). One dispute per line
  (unique on `line_id`); a decided one is reopened through the Dispute Center, never opened twice.
  `POST /api/daily-deductions/disputes` checks the line is in the ACTIVE released snapshot and is the
  caller's own.
- **The case** is kind `daily` in the Dispute Center. `daily_deductions_disputes` keeps its own copy
  of the line (days, amount, dates, reason), because withdrawing a line deletes it and a superseded
  snapshot cascades its lines away. Messages live in `daily_deductions_dispute_messages`. The owner
  is the employee, matched on the compact HR id; the Super Admin decides (he alone releases a daily
  line); the Deductions module's readers may read.
- **Accept** withdraws the line (`withdrawDailyLine`) and the days are never charged again for that
  employee and that category. Both month-end collection doors in `src/lib/deductions/collect.ts` and
  the daily tally (`runConnectorForRange`) pass their drafts through `applyAcceptedDailyDisputes`
  (`src/lib/daily-deductions/accepted-dispute-days.ts`): a draft wholly on won days is dropped, an
  exact one-day-per-date draft is narrowed and re-priced through `scaleDeductionAmountToKeptDates`
  (a CRM Thursday keeps its half-day weight), and a draft whose day count differs from its dates (a
  vacation request) is kept and named in a note for a hand narrowing. The read **fails closed**: if
  the disputes cannot be read, collection stops rather than charge a won day.
- **Reject** keeps the line; it is charged at month end like any other.
- **No reduce** — a released line is withdrawn whole or it stands.
- **The calendar** — every day of an accepted daily dispute is a ✓ Verified entry on the Private
  Calendar (`selectAcceptedDailyDisputeCorrections` in `accepted-deduction-days.ts`), display only.
- **Reopen** puts the status back to `open`, which lifts the spare and the ✓ with it.

Pinned by `tests/daily-deductions-disputes.test.ts`. Migration:
`supabase/migrations/20261113181500_daily_deductions_disputes.sql`.

## Money owed back after a paid month

A published, paid month is a record of what was paid. It is never rewritten to agree with a later
decision. So when a reopened dispute cancels or reduces a deduction whose month is already paid, the
difference becomes a row in `dispute_refunds` with the first month whose payroll is still open as its
target, and the Additions step pre-fills **Other Additions** with it and its reason
(`src/lib/automated-payroll/dispute-refunds.ts`). It is a RECOMMENDATION: HR sees the figure with the
month it gives back and confirms the step, exactly like the standing additions register, and a value
HR saved always wins. Deciding the case the other way a second time **cancels** the recommendation
rather than clawing back a payment.

**The rule in one sentence (owner, 2026-12-06):** a dispute approved for a deduction whose month is
already paid — "now we are in November, I approve a dispute from October or September" — is given
back in the **second part of the upcoming payroll**: the first month after the deduction's own whose
Part 2 is not yet confirmed, on **Part 2 → Additions → Other additions**. One-part employees are
included: Part 2 pays whatever the month owes beyond Part 1, so an addition made there is paid there.

**Accepted disputes on a released daily line follow the same rule** (owner, 2026-12-06, asked as
multiple choice: "Refund in next Part 2"). A daily line is never itself on a payslip — payroll charges
the MONTH deduction holding the same days — so on accept `planDailyDisputeRefund`
(`src/lib/dispute-center/daily-refund.ts`) prices what that month deduction's **decision** charged
for the disputed days (`payrollCharge`, then `scaleDeductionAmountToKeptDates` for a part of the row,
so a CRM Thursday comes back as the half day it was charged as) and, where that month is final,
records a `dispute_refunds` row of kind `daily`. It is planned before the first write, so a failed
read stops the decision. A share it cannot price honestly (an amount-unit row partly disputed, or
charges spread over two paid months) is never guessed: the reviewer is told the figure to add by
hand. A later reject cancels the refund while its month is still open. Migration
`20261206050831_dispute_refunds_learn_daily.sql` lets the table hold a `daily` case. Pinned by
`tests/daily-dispute-refund.test.ts`.

The opposite direction has no automatic answer and must not be invented: a weekly-review day upheld,
then revised to rejected after that month was paid, raises a NOTICE on the decision —
"that month is already paid, so this day cannot be charged in it; decide where it is taken in
Automated Payroll" — instead of silently charging it to a different month.

### What "charged before" means, and six ways it was wrong (fixed 2026-10-09)

Every money sentence on a deduction dispute is `charged before − charged after`, so the whole screen
rests on one question: what does this deduction charge? The answer is its **decision**, never its
publication line — owner, 2026-10-07, in `buildDeductionBuckets`: *"a candidate counts iff its
decision is 'Approved for Payroll' … Whether the line was pushed is not read here at all."* The
dispute path read the LINE, and the two disagree in both directions:

1. **A refund of nothing.** Approved but never pushed means no active line, so "charged before" read
   0.00 and a dispute the employee WON gave nothing back while payroll charged the month in full.
   `payrollCharge` (`src/lib/dispute-center/deduction.ts`) now asks payroll's own `candidateAmount`
   and `isConfirmedForPayroll`, so one person's money never has a second opinion.
2. **A refund twice over.** A line withdrawn by an earlier decision read 0.00 the same way, so the
   next decision looked like money going back and recommended a second refund on top of the live one.
3. **A "reduce" that raised the charge.** The ceiling was the line's days, or — with no live line —
   the DETECTED days, the one figure nobody has decided: a deduction already cut to 1 day in the
   workspace could be "reduced" to 3 of its 4 detected days. The ceiling is now what it charges now,
   and a deduction charging nothing cannot be reduced at all.
4. **A reject that changed nothing.** "The deduction stands" was a message and not a figure: after an
   accept was reopened and then rejected, the module still held Do Not Take Action, payroll charged
   nothing, and the refund from the accept stayed live. A reject now restores the charge recorded by
   this dispute's FIRST decision event (`chargedValueBefore` — the decision row is overwritten each
   time, so the event trail is the only record of what it charged before) and pushes the line back.
5. **A second decision with no reopen.** Nothing refused one, and each decision measured what it owed
   against what the last one left. `isDecidedByEvents` now refuses it in the same words the weekly
   review uses, and the decision panel no longer offers the buttons while a reopen is only requested.
6. **A unique violation after the money moved.** `recommendDisputeRefund` discarded
   `cancelLiveRefund`'s answer, so a case whose earlier refund had already been PAID hit
   `dispute_refunds_one_live_per_case` (23505) *after* the decision was recorded. It now recommends
   nothing, says so, and hands HR the difference to settle.

And one on the same path that is not about a figure: a `recordDecision` that fails **after** the line
was withdrawn now puts the line back and names the state it leaves behind, instead of reporting a
plain failure while payroll charges a figure the portal no longer shows.

**The weekly-review side had the same first defect, and it bit harder there.** `digest-money.ts` read
`chargedBefore = line?.appliedAmount ?? 0` for the month-end fingerprint deduction behind a disputed
day. On that path "approved, not yet pushed" is the *ordinary* state of a day for days at a time —
the bridge approves the candidate when the month closes and the push is a separate act — so a day
upheld inside that window gave back **0.00** while payroll charged it in full. The rule now lives
once, in `src/lib/dispute-center/charge.ts`, and both paths ask it: two copies of "what does this day
cost" are two answers to one person's money. `activeLineFor` deliberately no longer returns an amount
at all — the line says whether the employee can SEE the deduction, nothing more.

### The refund had to survive the Additions confirm

`confirmStep` persists every visible row, so the first Additions confirm wrote
`other_additions = 0.00` for the whole population — and `pick` in `recommend.ts` prefers a saved
figure over the feeder for ever. A refund recommended after that confirm could appear nowhere: not on
the step, not in the drift report, not in the Part 2 gate. The money was owed and nothing could pay
it.

`p2_additions` is now on `MODULE_SOURCED_STEP_KEYS`, the repo's own answer to exactly this shape of
problem: the confirm records what the feeder was proposing at the time, so a zero nobody chose is
told apart from a figure HR typed. The refund swaps back onto the row
(`takeCurrentModuleFigures`), the Part 2 confirm refuses while confirming would pay the month without
it, and a save no longer stamps an untouched 0.00 as somebody's own figure. One consequence worth
knowing: a saved **zero** in Other Additions never suppresses the refund's reason, because without a
reason the re-confirm that block asks for was refused outright by `assertAdditionsReasonsPresent` —
money with no explanation. A zero explains nothing and needs no explanation of its own; a figure HR
actually typed still suppresses it.

## One decision at a time, all or nothing (13 November 2026)

Enterprise audit finding F-PAY-005. A deduction dispute's decision is several writes: the payslip
line comes off, the decision is written, the smaller figure goes back on, and a refund is recommended
or cancelled. The "decided" event is written last. Before this change, the "already decided" gate was
a plain read in front of all of them. Two decides could both pass it, and a failure part-way left the
case reading open while payroll already charged the new figure.

`decideDeductionDispute` (`src/lib/dispute-center/deduction.ts`, helpers in `decision-claim.ts`,
migration `20261113162318`) now works like this:

1. **Claim.** `phx_claim_dispute_case_decision` claims the case in one statement before anything is
   written. A second decide meets the live claim and gets a Conflict. A claim left by a request that
   died lapses after 5 minutes (`DISPUTE_DECISION_CLAIM_LAPSE_MINUTES`; the SQL carries the same
   figure).
2. **Re-check.** "Already decided" is asked again under the claim.
3. **Before-state.** The before-state of everything the decision may touch is captured and stamped on
   the claim.
4. **What each write left.** After every write, the state is read again. The decision is pinned to the
   `updated_at` its own write returned, for every later read too. So a write somebody else makes in
   between is never taken as this decision's own.
5. **Claim still held.** Just before the last write, `phx_renew_dispute_case_decision` proves the claim
   is still held by this token and renews it. Stamp, renew and release by token all throw the
   claim-lost Conflict when they touch no row, never a silent success.
6. **Last write.** The refund events and the "decided" event go in one insert, as the last write.

**On a failure after the first write** (a lost claim included),
`phx_restore_deduction_dispute_state(before, left, actor)` runs in one transaction. A row is put back
only while it still equals what this attempt left.

The claim stops other dispute decisions. It does **not** stop the Deductions workspace or a month
push. So if anybody changed a row in between, the undo puts back nothing: it names the rows, and writes
a `dispute_decision_undo_refused` audit row.

All or nothing, because a half-undo is another half-state, and the one-active-line and
one-live-refund indexes would refuse most mixes anyway. Every line and refund statement is scoped to
this candidate and this case.

**Where the undo fails or refuses**, a `decision_interrupted` event marks the case **Needs attention**,
with the contested rows in its details. A lapsed claim that still carries a before-state is marked the
same way.

**The decision history.** The history trigger `phx_deductions_decisions_history`
(`20261113151739_deduction_decision_history.sql`) records inserts and updates only. So when the undo
deletes a decision row that did not exist before, it writes that history row itself, in the trigger's
own detail shape: action `decision_removed`. The trigger is never changed or disabled.

**A step whose outcome is unknown.** A step can throw after it has already committed, because the
reply was lost. Its re-read can also fail. Either way nothing can tell whether the step changed
anything. The undo still puts back what is known, but the reviewer is never told "put back": the case
is marked "needs attention" and the event names the step.

The earlier refund is cancelled as its own step, before the new one is recommended. So a failed insert
can no longer leave the earlier refund cancelled behind a "nothing changed".

When the last insert (the `decided` event) fails, the timeline is read first. If a `decided` event new
since the claim is there, the decision was recorded and is answered as made, with nothing undone. If the
timeline cannot be read, the outcome is unknown.

The marker's details (HR ids, notes, refund rows, error text) are stripped from the employee's case
payload (`eventsForViewer`).

**A payroll step re-opened by the failed attempt is not undone.** HR re-confirms that step in the
month's Automated Payroll run, and its figures recompute from the restored decision and lines.

**What cannot be put back:**

- `updated_at` is stamped again on any restoring write.
- A publication row created by the failed attempt stays, with zero lines. `deductions_audit` refers to
  it and is append-only.
- The audit trails stay.
- Publication lines and refunds carry no revision column. So a change somebody else makes in the
  instant between this attempt's write and its re-read is taken as this attempt's own.

Pinned by `tests/dispute-and-deduction-atomic.test.ts`.

## The dispute, on the deduction's own row (9 December 2026)

His words, looking at the CRM tab of the Deductions module: *"if a deduction is appeared and it was disputed
show this and show the approval on the dispute either approval or refuse … in the same screen I am opening on
it, show that this day is disputed and the disputed is approved. Not me or rejected or anything, show me."*

Until then a category tab said only what the **module** decided — Pending, Approved for Payroll, Do Not Take
Action. Whether the employee had argued with the deduction, and what he was answered, lived on the Disputes tab
and in the Dispute Center. So a row reading "Do Not Take Action" could be a deduction cleared outright or one
whose dispute was accepted, and the tab could not tell the two apart. The row he pointed at was exactly that:
AI-0020's CRM day of 19 November 2026 carried two dispute messages and an accept decided on 22 November
at 22:58 Cairo, and the tab showed none of it.

**What a row shows now.** Under its status badge, on the desktop table and on the phone card alike:

| On the row | When |
| --- | --- |
| **Disputed — not decided yet** | the employee opened a dispute and nothing answers it, or it was reopened |
| **Dispute accepted** | the newest decision on it is an accept |
| **Dispute rejected** | the newest decision on it is a reject |
| **Dispute reduced to N days** (or an amount) | the newest decision is a reduce, with the figure it was reduced to |
| **Dispute needs attention** | a decision on it stopped half-way (the all-or-nothing section above) |

and beneath it: "Decided" or "Opened" with the Cairo time, who decided it, "The employee asked to reopen it."
when he has and nobody answered, the note written with the decision, and **Open the dispute** — a link to the
case in the Dispute Center. A row nobody disputed shows nothing extra.

**Two kinds of dispute can sit on one month deduction, and a row shows both:**

- **The deduction's own dispute** (kind `deduction`, its comment thread). Where it stands is read exactly as
  the Dispute Center reads it — decided when the newest `decided` event is newer than the newest `reopened`,
  plus the old case of a cancelled deduction decided before events were recorded — and the outcome is the
  decision event's own `outcome`, never guessed from the module's status. That is what separates "accepted"
  from a deduction simply set to Do Not Take Action.
- **A dispute on a daily deduction released during the month** (kind `daily`), for the same person, the same
  type and at least one of the row's days. Its line names which of the row's days it is about. A daily dispute
  about another day of the same person is not drawn on this row.

Calendar disputes and weekly-review disputes are **not** on the row: neither is a dispute of this deduction.

**It reports; it never decides.** Nothing on the row accepts, rejects, charges, refunds or notifies, and no
figure moves. The decision is still made on the Disputes tab or in the Dispute Center, by the one rule.

**A failed read is said.** `loadDeductionRowDisputes` throws when a read fails; the candidates route then
returns the deductions with `disputesUnavailable: true` and the tab prints a notice that the dispute status
could not be read. A row with no badge would otherwise read as "nobody disputed this".

Where it lives: `src/lib/dispute-center/row-disputes.ts` (`monthRowDispute`, `dailyRowDispute`,
`selectRowDisputes`, `loadDeductionRowDisputes`), joined onto each row by
`app/api/admin/deductions/candidates/route.ts`, drawn by `RowDisputeNote` in
`src/components/admin/deductions-workspace.tsx`. Pinned by `tests/deduction-row-dispute-state.test.ts`.

## The case briefing

Super Admin only (`assertAssistActor`). It reads the case's own records — the day's calendar
evidence, the figures, the whole conversation, the history — numbers them, and asks the model to state
what they show, with every statement naming the fact numbers it rests on.

Then it **checks the answer** (`src/lib/dispute-center/assist-verify.ts`). A statement that cites no
fact is dropped. A statement whose times or figures do not appear in the facts it cited is dropped.
The count of dropped statements, and the reason for each, is shown on the screen rather than hidden —
a hedged invention is indistinguishable from a finding, and this screen is where one person's pay is
decided. Every surviving statement is rendered beside the records it cited, because the one thing the
verifier cannot catch is a sentence whose words are wrong while its numbers are right.

Each briefing is saved with a fingerprint of the facts it was built from, so re-reading an old one
says "the case has changed since this was written" instead of reading as current.

The model is told, in as many words, never to accuse anybody and never to use the words fraud, lying,
guilty, innocent or suspect. It describes records; the judgement is the reader's.

## Pictures

Either side may attach up to four pictures to any reply (his "upload a picture in both"). Calendar
and weekly-review pictures live in the private `dispute-attachments` bucket and are served only by
`/api/dispute-center/attachments/:id` after the participant check; deduction pictures keep the store
they were given on 8 October (`deductions-dispute-attachments`). Every picture goes through the one
sniffing rule (`checkDisputeImage`), so a file refused on one dispute screen can never be accepted on
another. The storage key is the case plus the picture's own uuid — an uploaded file name never reaches
it.

## The gate

The routes are registered on `attendance:read`, which only decides who reaches the ROUTE. Who may
read or write a given CASE is each module's own rule, applied per case by
`src/lib/dispute-center/participants.ts`: the employee it belongs to, that module's reviewer, and for
deductions the company-wide readers who may read and not write. A named weekly-review reviewer never
rules on their own pay; the Super Admin is exempt, because nobody is above him. A line manager
holding `attendance:read` opens the page and sees nothing of a rep's pay-affecting dispute.

## Explaining a day — the reason list (16 November 2026)

> "deeep audit the disputes … what comes to me in the calendar dispute for the admin that something is
> wrong and is I don't like it. No, make the rep write whatever he wants … There's nothing wrong. He's
> the one that has the issue … find a more professional, easier, accurate way."

The audit behind it (production, 16 Nov 2026): 82 calendar requests, 70 accepted; 56 claims under 25
characters; 37 requests for one training week, each decided alone; 21 filed more than 7 days late;
one employee filed the same two days twice; leave claims accepted with no leave on file.

So no dispute opens with free text saying the system is wrong. The employee **explains** the day:

| Reason | Who confirms it |
| --- | --- |
| Training | his direct manager, the manager above, or the Training Manager |
| Meeting | his manager |
| Double visit | his manager |
| Something else | nobody — at least 4 words and 25 characters, read by the Super Admin directly |

His answers, each asked as multiple choice: **build it, one PR**; a day can be explained **until its
payroll month is confirmed**; an unlogged visit is **not a reason** (Phoenix CRM is the only proof of a
visit — changed for the calendar on 5 December 2026, see "Visits I did not log on Phoenix" below);
**"manager first then me but remove device problem choice"** — there is no device-problem reason.
A day that was leave is never explained: the form links to the leave request.

- **One action for many days.** The calendar's "Explain this day" ticks other unexplained days of the
  month with the same reason (14 days at most, never a future day). Each day is its own request row, all
  sharing one explanation group, so the confirmer answers once and the Super Admin can accept the group.
- **The confirmer answers first** at the top of his own Disputes page ("Waiting for your confirmation"),
  told in-app and by push, never by email. His answer is information: the decision stays the Super
  Admin's, who is told when it lands.
- **The Super Admin's Calendar Disputes inbox** is grouped: *Ready for your decision* (confirmed, no
  confirmer needed, or filed before the list), *Not confirmed*, *Waiting for the person they named* —
  each by reason. **Accept all** takes two clicks and is offered only on a group where every request was
  confirmed by the person named; never on Something else and never on a request filed before the list.
- **Both deduction boxes** (the monthly ledger's and the released daily line's) open with the same list.
  Their days are the deduction's own, fixed by HR, so neither the 14-day cap nor the date checks apply;
  later comments on the conversation stay free text. A dispute opened before 16 Nov carries on as it was.
- **One day, one review.** A day explained on the calendar is refused on a deduction dispute and the
  other way round (`assertDaysNotExplainedElsewhere`), and a day whose payroll month is confirmed is
  refused on the calendar with the way out named (dispute the deduction).
- **What the reviewer reads first** on every case is the reason and where the confirmation stands
  (`explanationFacts`), green when confirmed, red when declined.

Where it lives: the list and its check in `src/lib/dispute-center/explain-reasons.ts` (pure, shared by
the forms, the server and the test); who may confirm, saving and the confirmer's answer in
`src/lib/dispute-center/explanations.ts`; the table `dispute_explanations`
(`supabase/migrations/20261116234054_dispute_explanations_reason_list.sql`). That migration also added
`private_calendar_data_disputes.day_part`; nothing writes it and it stays `whole` — an explanation covers
the missing part of a day, so a half-day choice would have meant re-pricing the full-day charges.

## Visits named in a request (5 December 2026)

> "In calendar disputes … find all people that are submitting real visits, example PD-0043 and others,
> and add those visits in her visit record to count as visits." Then: "make this a concept. Whenever anyone
> submit doctors in calendar disputes, and they can be, you find them in their list, add them, count them
> as visits, instead of me then taking them manual doing."

Then, the next message, before any request was entered: "But wait, to avoid false visits and violation, there must
be confirmation first." Asked how, he chose **"You tick each one"**: accepting a request enters nothing, the
Super Admin sees the doctors Phoenix found and ticks the ones to enter. And **"Keep it, fix in one PR"**: the
first version (#930, where an accept entered every name found) stayed live until this replaced it.

People explaining an empty day under **Something else** (and under **Double visit**) often write the
customers they saw. What changed is that the names an accepted request carries can become visits, **one tick at
a time**. Since later the same day a calendar day also has a reason of its own for this, picked from the person's
list rather than typed (next section); a request under that reason shows no box here, because its visits are
decided one by one.

**Accepting a request enters no visit.** On a calendar case in the Dispute Center, the Super Admin sees a box,
**"Visits named in this request"**. It reads the request's words against that person's **own** Phoenix CRM list
for that day and lists every customer it finds, with what he needs to judge each one:

- **On that day's plan, or not.** A rep's sent weekly plan for that day (`onSentPlan` on the missed-record form);
  a manager's own plan for that day (`planned` on `loadManagerNamedVisitList`, the same single-visit half-days the
  manager's day page reads).
- **Not validated yet.** A customer still waiting for validation; the visit counts once he is, as his own would.
- **Already visited that day** (kept as it is, cannot be ticked), **entered from this request** (cannot be ticked
  again), or **a vacant area with no address on file** (enter it by hand).
- Beside the list: a name that fits **more than one** customer (not offered) and a name that is **nobody** on the
  list.

Only the ones he **ticks** are entered, with **"Enter the ticked visits"**, and only once the request is
**accepted**: on a request still waiting the box shows the list and says to accept it first. Nothing starts ticked.
The Calendar Disputes inbox shows the same list on each card (read when he asks, not for every card at once); after
an Accept it says no visit was entered and links to the case, where he ticks.

- **Read only for Something else and Double visit, explained for ONE day.** Training and Meeting name who was in
  the room, never a visit. A request explained over several days cannot say which visit was on which day, and a
  request filed before the reason list has no explanation to read. `namedVisitRequestSkip` in
  `src/lib/private-calendar/named-visit-rules.ts` (the browser-safe half; the box and the inbox load it). A request
  that names no visit shows no box.
- **Matched one short line at a time** (six words at most; a sentence is never mined for names), spelled as the
  database folds a customer's name (`customerNameKey`). Two names agree when they share the first and the last word
  with at least two words each, the shorter inside the longer, or word for word; a one-word line answers only a
  pharmacy of that name. A name that fits nobody, or two people on the list, is **left out**. `matchNamedVisits`,
  pure, in `src/lib/private-calendar/named-visits.ts`.
- **The tick is checked again on the server.** `enterTickedNamedVisits` refuses a request that is not accepted, an
  empty tick list, and any key the request's words no longer find on the list (read afresh), before it enters
  anything. A ticked visit that can no longer be entered is reported, never forced.
- **Entered through the Super Admin's own missed-record doors**, so every rule those doors keep still holds (one
  visit a customer a day, nothing after the person left, a line not yet started is refused): `enterMissedVisit`
  for a rep, `enterManagerMissedVisit` for a district, regional or product manager. **Planned**, so it counts at
  once and waits on nobody. The visit reads "Entered by the Super Admin" and carries the comment "Entered from the
  calendar review request for Tue 1 Dec."
- A manager's **double visit is not offered**: riding with a rep is the rep's visit to log, naming the manager (the
  manager plan's own rule).
- **Nobody is told.** The person was told the request was accepted; the doors send nothing for a planned rep visit or
  a manager's own visit. One audit line per tick (`private_calendar_named_visits`).
- **The same visit id every time** (`namedVisitId`, from the request and the customer). A second tick of the same
  customer, or the runner, enters nothing twice.
- **A rejection takes back exactly what that request entered** (`takeBackNamedVisits`, after the reply): a rep
  visit through `removeMissedVisit`, a manager visit through `adminDeleteRecord` — only rows whose id is the
  request's own, never a visit the person or anyone else entered.

The route is `GET` / `POST /api/dispute-center/cases/calendar/<request id>/named-visits`: Super Admin only
(`assertDisputeDecisionActor`, asked before the path is read), `POST` same-origin and a zod list of 1 to 60 keys.

The runner does the same from a checkout on `origin/main`: `owner-ops.ts enter-request-visits [--request <id>]
[--employee <HR id>]` LISTS what each accepted request finds and enters nothing; `--request <id> --customers
<key,key>` enters only those keys (dry run, then `--apply`), and `--apply` without `--customers` is refused
(`docs/owner-operations-recipes.md`, "Enter the visits an accepted review request names").

Where it lives: `src/lib/private-calendar/named-visits.ts` (the matcher, the visit id), `named-visit-rules.ts`
(the reasons, the skip rule and the shapes, browser-safe), `named-visit-entry.ts` (`previewNamedVisits`,
`enterTickedNamedVisits`, `takeBackNamedVisits`), the route above, `src/components/disputes/named-visits-panel.tsx`
(the box), the take-back hooks in `decidePrivateCalendarDataDispute` and `decidePrivateCalendarDataDisputes`
(`src/lib/private-calendar/disputes.ts`, a rejection only), and the manager list read `loadManagerNamedVisitList`
(`src/lib/phoenix-crm/server/manager-missed-records.ts`).

## Visits I did not log on Phoenix (5 December 2026)

> "with every doctor the rep writes in the calendar dispute, he must clarify why didn't he do this visit or
> submit it on Phoenix, and if he tell that for example no network or anything like this, tell him why didn't
> you use the offline app. So let him choose ready-made, make him choose ready-made answers, and this is a must.
> Okay, and optional to write a comment, and the approval is per visit, and I can select and multiple respond on
> approval or rejection of visits, and my response is written optional."

His four answers, each asked as multiple choice:

- **"New reason, pick from list"** — a fifth reason, **Visits I did not log on Phoenix**, offered on the calendar
  only. The person never types a name: they tick customers from their **own** Phoenix CRM list for that day.
- **Four answers to "why was it not logged", one required** — *No network*, *Phoenix showed a message and did not
  save it*, *I forgot to log it*, *Something else*. He refused a fifth, "it did not show": "this must never happen
  that someone log a visit and it not show".
- **"Ask about offline app"** — on *No network* a second question: "Phoenix saves a visit without network and
  sends it when the signal returns. Why didn't you use it?" — *I didn't know it works without network*, *I tried
  and it did not save*, *Phoenix was not on my phone*, *Something else*. One required.
- **"Visits decide the day"** — each visit is approved or rejected on its own, many ticked and answered with one
  press, the reply optional; an approved visit is entered and counts at once; the day closes itself when its last
  visit is decided.

How it works:

- **One day, the person's own list.** The reason explains ONE day (`EXPLAIN_UNLOGGED_ONE_DAY`) and never a
  deduction box, monthly or daily (`reasonFitsCase`, refused on the server with `EXPLAIN_UNLOGGED_CALENDAR_ONLY`).
  The picker reads the territories the person holds as their own rep, that day's list and the plan they had sent:
  each customer shows whether they were on that day's plan and whether they are validated yet. A customer
  **already logged that day** is shown and cannot be picked — that visit already counts. A manager keeps no rep
  list, so the picker says so and the day is explained with another reason. 40 visits at most.
- **Every visit answered before Send.** `unloggedVisitProblem` is asked by the form (the button stays off and the
  first unanswered customer is named) and by the server, so they can never disagree. *Something else*, on either
  question, needs the comment; otherwise the comment is optional (1,000 characters).
- **Nobody confirms it** (`initialConfirmationStatus` is `not_needed`). The server reads the list again when it is
  sent and refuses a pick that is not on it or was logged meanwhile, **before** the request is saved; the claims
  are saved in one insert, and a failure removes the request.
- **The Super Admin decides each visit.** On the case in the Dispute Center ("Visits not logged on Phoenix") and
  in one queue at the top of the Calendar Disputes inbox ("Visits waiting for your decision"), every waiting
  visit with its answers and comment. He ticks any number, writes an optional reply, and presses **Approve N
  visits** or **Reject N visits**. A day under this reason is never in **Accept all** and its card points to the
  queue.
- **An approved visit is entered at once** through his own missed-record door (`enterMissedVisit`), **planned**,
  so it counts at once (a customer not validated yet counts once validated), with no location and "Entered by the
  Super Admin". Its id is `namedVisitId(request, customer)`, so a second press writes nothing twice. An approved
  visit that can no longer be entered is left waiting with the reason.
- **The visits decide the day.** When the last visit is decided the request closes itself — **accepted** if any
  visit was approved, **rejected** if none was (`requestOutcomeFromClaims`), its note "2 of 3 visits approved."
  — and only from waiting. While any visit waits, the day-level Accept and Reject are refused
  (`VISITS_DECIDE_THE_DAY`), one at a time and together.
- **Reopen and reject.** A reopened request puts its not-approved visits back in front of him
  (`reopenRejectedClaims`); an approved visit stays on the record. A whole-day rejection after a reopen takes back
  exactly the approved visits (`takeBackNamedVisits`) and marks their claims "Taken back".
- **Who is told, and how.** The person reads each visit's status and the reply on their Disputes page; when the
  day closes they are told in the app and by push. **Never email.**

Where it lives: the answers, the checks and the shapes in `src/lib/private-calendar/unlogged-visit-rules.ts`
(pure, browser-safe); the picker's list, the saved claims and the decision in `visit-claims.ts` and
`visit-claims-store.ts`; the auto-close `closeCalendarRequestFromVisits` and the guards in `disputes.ts`; the
routes `GET /api/private-calendar/unlogged-visits?date=` (the person's own list), `GET` / `POST
/api/private-calendar/visit-claims` (the queue and the decision, Super Admin only, asked before the body is read)
and `GET /api/dispute-center/cases/calendar/<id>/visit-claims` (one case, for its owner or the Super Admin); the
screens `src/components/disputes/unlogged-visits-picker.tsx` and `visit-claims-panel.tsx`. The table is
`private_calendar_visit_claims` (`supabase/migrations/20261205225851_private_calendar_unlogged_visit_claims.sql`,
applied to staging and production on 5 Dec 2026): one row per visit, the offline answer present exactly on *No
network*, *Something else* carrying words, one customer once per request, row security on with no policy and no
browser grant.

## The Accepted view on the Deductions Disputes tab (9 December 2026)

Owner, 9 December 2026, after reading the accepted deduction disputes out of the database: *"in deductions
module show these"*. Accepting a dispute clears its deduction (Do Not Take Action), and a cleared deduction
leaves the Disputes tab's inbox — so the module that raised a deduction had no screen that could say which of
its days an employee argued with and won. The case never disappeared (it stays in the Dispute Center); the
Deductions module simply could not list it.

The Disputes tab on `/admin/deductions` now has a fourth filter, **Accepted**, beside Waiting for reply,
Answered and All. It lists every deduction dispute that stands accepted — month-end and released daily in one
list, newest acceptance first — with the employee, the day, the deduction and what it found, the employee's own
opening words, what the deduction was worth, any refund still recommended, and when and by whom it was
accepted. Three tiles above it count the disputes, the employees and the money cancelled, from the rows on
screen (the name search narrows them). A table when the tab is wide, cards when it is narrow.

**What "stands accepted" means.** A month-end dispute by the calendar's own three-part rule
(`accepted-deduction-days.ts`): its newest decision is an accept, nothing reopened it since, and the module's
decision still reads "Do Not Take Action" — so a deduction HR put back, a reduce and a reject are never listed.
A released daily dispute while its own status is `accepted`; a granted reopen puts it back to `open`. A
deduction whose row a later collection retired is **kept and marked**, because the dispute was accepted and
hiding it would make the list disagree with the Dispute Center.

**It is read only.** Each row links to its case in the Dispute Center, where a decision is made and reopened;
the view has no button that changes anything. The read is `listAcceptedDeductionDisputes`
(`src/lib/dispute-center/accepted-deduction-disputes.ts`) and it rides on the tab's own
`GET /api/admin/deductions/comments`, behind the same gate (`deductions:read` and the module's read actors).
It is a second, independent read, so a failure hands the tab `accepted: null` and the inbox still loads — and
the view then says the list could not be loaded, never "no accepted disputes". Unlike the calendar's
best-effort read of the same events, the loader throws: a list that silently came back short would read as
"nobody else won a dispute".

Measured on production the day it was built: 19 standing accepted disputes (13 month-end, 6 daily) for 13
employees, 9,335.49 EGP of deductions, 8 refunds still recommended.

## What it is pinned by

| Test | What it refuses |
| --- | --- |
| `tests/deductions-accepted-disputes-list.test.ts` | a rejected, reduced or reopened dispute listed as accepted, one whose deduction HR put back, an HR reply shown as the employee's claim, an open daily dispute, a cancelled refund, a retired row dropped or unmarked, an unpriced deduction shown as 0, a failed read shown as an empty list or taking the inbox down, a table that can scroll sideways |
| `tests/private-calendar-named-visits.test.ts` | a name matched on one short word or to two people, a request read for Training or Meeting or over several days, an accept that enters a visit, a tick not checked again on the server or entered on a request not accepted, a box that starts ticked, a browser file importing the server half, an entry that is unplanned, tells anyone or writes a Phoenix table by hand, a rejection with no take-back, a take-back that could remove a visit the request did not enter |
| `tests/private-calendar-unlogged-visits.test.ts` | an answer list other than his four and four, an answer saying a logged visit did not show, No network without the offline question, Something else without words, the reason on a deduction box or over several days, a confirmer for it, a day-level decision while a visit waits, a day that closes before its last visit or the wrong way, a picked visit not taken back on a whole-day rejection, the table without its checks or with a browser grant, a decision route that reads the body before the Super Admin check, a Send button that does not wait for every answer |
| `tests/dispute-explanations.test.ts` | a device-problem or leave reason, a named reason with no confirmer, "Something else" in a few words, a calendar explanation over 14 days or in the future, a confirmer told by email, a day explained in two modules, an inbox that calls the day wrong or bulk-accepts an unconfirmed or free-text request |
| `tests/daily-deductions-disputes.test.ts` | a released daily line with no Dispute box, a won day charged again by either month-end door or the daily tally, an open or rejected dispute sparing a day, a reduce on a daily case |
| `tests/dispute-center-state.test.ts` | a stored state, a case that expires, an employee reopening their own case |
| `tests/dispute-center-participants.test.ts` | a case readable on `attendance:read` alone; a decide or reopen that does not assert the participant inside the domain helper |
| `tests/dispute-center-assist-accuracy.test.ts` | a statement with no citation, or with a figure the cited records do not hold; a stale briefing read as current |
| `tests/dispute-center-digest-revision.test.ts` | a reader of a settled day that answers from the first decision for ever; the day's cost read off the payslip line instead of the decision, a candidate read missing the columns that rule needs, and a line helper carrying a money figure again |
| `tests/dispute-center-refunds.test.ts` | a refund paid twice, a cancelled refund paid, a published month rewritten, a storage key carrying a file name — and every one of the six money faults above: a charge read off the payslip line, a reduce measured against the detected figure, a reject that records nothing, a second decision with no reopen, a refund recommended over one already paid, a frozen 0.00 in Other Additions |
| `tests/deduction-row-dispute-state.test.ts` | a disputed deduction whose row shows no dispute, an outcome read off the module's status instead of the decision, a reopened dispute still reading decided, a daily dispute drawn on a row that does not hold its day, a failed read shown as "no dispute", the note missing from the desktop row or the phone card |

## The migration

`supabase/migrations/20261009120000_dispute_center.sql` — the `dispute-attachments` bucket and its
table, `attendance_digest_dispute_messages`, the append-only `dispute_case_events` and
`dispute_assist_entries`, `dispute_refunds` (one live recommendation per case),
`automated_payroll_draft_rows.other_additions`, reversing entries in
`attendance_annual_balance_charges`, and `phx_attendance_revise_digest_dispute`.

## Released daily deductions on the deductions screens (26 December 2026)

Owner, 26 December 2026, about a regional manager's released daily deductions: *"He disputed. Why I can't find
this dispute? … Although I went to deduction disputes … I also didn't find it."* Three disputes had been open since
the day before. They were in the Dispute Center, and the bell and the phone notice had linked there, but the two
pages where he looked could not show them. A dispute on a released daily deduction keeps its own table
(`daily_deductions_disputes`); the Deduction Disputes page, its sidebar number and the Needs You board read the
month deductions' comment threads alone, and Daily Deductions read no dispute at all.

Now:

- **Deduction Disputes** lists every daily dispute that is not accepted as a card in the same inbox, newest word
  first, counted in the same tiles. The record, the conversation and the decision are the Dispute Center's own
  parts on its own routes (`src/components/admin/deductions-daily-dispute-card.tsx`), so a decision made here is
  the decision made there. An accepted one is listed under Accepted, as before.
- **The number** (sidebar and Needs You) adds `countDailyDisputesAwaitingReviewer`: open with the employee's word
  last, asked to be reopened, or stopped half-way.
- **Daily Deductions** marks the disputed line and links to the case (`loadReleasedLineDisputes`), on the table
  and on the phone card.

A read that fails is said on the screen, and fails the number; it is never shown as "no dispute".
