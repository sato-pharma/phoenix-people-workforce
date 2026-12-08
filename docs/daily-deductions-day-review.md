# Daily Deductions — deduct a day by hand

**Owner, 23 Nov 2026:** "I want to be able to choose a person and choose a date. It doesn't have to be the
system identifying … I choose the person, I choose the date, and then his activity record for this day
appear to me. Then I can push deduction for this day to a person with a comment shown to him, and this if
approved to payroll, then it is deduction to be added to the payroll."

## What it does

A panel at the top of **Daily Deductions** (`/admin/daily-deductions`), for the Super Admin only:

1. **Choose a person** by name (the same picker as the Deductions screen's "Add a deduction"; it offers
   current staff plus anyone who left in the chosen day's month) and **choose a day** (today or earlier).
2. **The day's record appears** — everything the private calendar's one-day reader
   (`getPrivateCalendarDayEvidence`) holds for that person and day: fingerprint punches and corrections,
   Phoenix CRM field visits and double visits, leave, excuses, outstation trips, holidays, interviews and
   the approved plan. A plan is marked "what was intended, not a record". When a source cannot be read the
   panel names it, so an empty list is never mistaken for "nothing happened".
3. **The deductions already on that day** are listed (any live row whose charged days include it). While
   one exists the push is off: one day is charged once.
   So is a day already **released on this page** (a line of the active snapshot under "Released to
   employees" whose days include it): those lines are a separate store, and the month collection charges
   the same day later, so a push on top would charge it twice. Withdraw that line first. When the released
   list cannot be read the push stays off and the panel says so.
4. **Push** one day or half a day, each shown with its price (Base ÷ that month's calendar days), with a
   **required comment** of up to 1,000 characters.

## How it reaches payroll

The push writes ONE month-module candidate (`deductions_candidates`):

| Field | Value |
| --- | --- |
| category | `other` — needs an approval, paid through Other deductions |
| source_system | `daily_day_review` |
| source_record_id | `day-review:<hr id>:<day>` — one per person per day, whatever the comment or size |
| dates | the day itself |
| unit / raw value | days / 1 or 0.5 |
| reason | the comment |
| month | the payroll month that day is charged to (`dayChargeTarget`: a one-part employee's 22nd onward goes to the next payroll month, with its cycle marker) |

It is born **Pending** (no automatic decision). Then:

- **The employee sees it at once** on their own Deductions page as "Under review", with the comment as its
  reason (the portal ledger reads every live candidate from September 2026 on).
- **The employee and their managers are TOLD at once** that it was raised and is under review — see
  "Who is told, and when" below.
- **Payroll charges it only once it is "Approved for Payroll"** on the Deductions screen, Other tab, in
  that payroll month — the same gate as every other category.
- **When it is pushed to the employee** from the Deductions screen after approval, a second notice says it
  is **recorded**; the employee's email carries the comment as "Comment from HR" beside the amount and the
  day (email only — in-app and Telegram stay free of figures and reasons, as for every deduction).

## Who is told, and when

**Owner, 8 Dec 2026:** "in daily deduction and pushed deductions to weam team but no any notification is
fi5red".

That night he pushed half a day (7 November 2026, comment "Weekly meetings are only on Thursdays.") to
the six Medical Reps of one District Manager, between 22:35 and 22:37 Cairo. The audit log held the six
pushes and `notification_events` held **nothing** for any of the six: the push wrote the Pending row and
called no notifier at all. The only notice a hand-pushed day ever raised was the later one from the
Deductions screen, after approval. Not a delivery failure — nothing was ever enqueued. (The Release
button on the same page was working: a line released the evening before produced five sent notices in
nine seconds.)

The push now tells people **as soon as the row is written**, through the same `notifyDeductionPushed`
every other deduction uses, with `stage: "under_review"` on the line:

| Who | Channel | What it says |
| --- | --- | --- |
| The employee | in-app, Telegram | "Deduction under review" — raised for that month, under review; **no amount, no comment** |
| The employee | email | the same title, with the amount, the size, the day, HR's comment and "charged only once approved for payroll" |
| The manager chain (District Manager, Regional Manager if any, National Sales Manager — never the CEO; a non-sales person's direct manager) | in-app, Telegram, **never email** | "Deduction under review for a team member", the person's name and the month, no figure |
| Hany Saad, for a Medical Rep under him | email copy | the same detail as the employee's email, in the third person |

Nothing in it says "recorded", "deducted" or "charged": a Pending day costs nothing until it is Approved
for Payroll.

- **The figure is the stored row's**, read back after the write — never the draft's. A row that could not
  be read back sends no figure.
- **One notice per pushed day**: the key is the candidate's id (`day-review:<candidate id>`), so a retried
  task sends nothing twice, and a day pushed again after it was cleared (a new row) tells the person again.
- **After the reply**: the notices run through `afterResponse`, so the Push button answers as before, and
  a notice that fails is logged and never undoes the push.
- The later push from the Deductions screen is keyed on its publication line, so it sends its own
  "recorded" notice — two moments, two notices.

## Why it refuses

- A day that has not come yet, a day before the person joined, a leaver's day after their last working
  day, or any day of a leaver with no last working day on record.
- A day already charged by another live deduction. Ignored: retired rows, rows marked "Do Not Take
  Action", a day the reviewer unticked, and Loan / Other entries typed on the Deductions screen
  (`manual_hr`, dated on the month's 1st as a placeholder — the publish-time day guard skips them the same
  way).
- A day already released on this page (`daily_deductions_lines` of the active publication whose `dates`
  hold the day), or a moment when that list cannot be read. The server push refuses it too.
- A second push for the same person and day (the candidate key collides).

🔴 **It claims its day.** Unlike a `manual_hr` entry, a `daily_day_review` row names a real day, so the
publish-time day guard (`findDayCollisions` and the database trigger on the publication lines) treats it
like a detected day. Refusing at push time says so while the screen is still open.

## Where it lives

- Rules (pure): `src/lib/daily-deductions/day-review.ts`
- Server: `src/lib/daily-deductions/day-review-service.ts`
- Route: `app/api/admin/daily-deductions/day-review/route.ts` (GET the day, POST the push; both
  `deductions:create` plus Super Admin)
- Panel: `src/components/admin/daily-deductions-day-review.tsx`
- The email comment: `DeductionPushNoticeLine.note` in `src/lib/deductions/notify-deduction.ts`, set in
  `src/lib/deductions/push.ts`
- The under-review notice: `buildDayReviewNoticeLine` (day-review.ts) → `notifyDeductionPushed`, whose
  stage wording is `deductionNoticeWording` in `src/lib/deductions/notify-deduction.ts`
- Tests: `tests/daily-deductions-day-review.test.ts`, and the after-the-reply pin in
  `tests/notices-after-the-reply.test.ts`

The one-day reader now also lists the day's **interviews** (it loaded them and never listed them), so the
private calendar's day evidence and this panel both show them.
