# The days a manager worked and was charged for (24 December 2026)

The owner asked whether a regional manager had really been absent on two December days, then: *"check all, list all
deductions, all months … identify any other gap and fix it"*. Every deduction since July was tested against every
record the system holds. The reps' "no CRM activity" days were sound: of 145 approved from July to November, none
holds a visit or a day activity. The managers' days were not. Five gaps, all fixed in one PR; no past month was changed.

## 1. Whoever went on another manager's own visit

A manager's own visits live in `phoenix_crm_manager_visits`, and the people he ticks under "Who went with you" in
`phoenix_crm_visit_companions.manager_visit_id`. Every reader read the visits for the manager who logged them; none
read the companions. A regional manager named on seven visits on 14 December had no record in any reader.

- `loadManagerVisitCompanionDays` (`src/lib/phoenix-crm/server/manager-plan-readers.ts`) reads them, folded into
  `loadPhoenixWorkEvidenceDays` as `withManager`. That is the one read behind the deductions, the private calendar, the
  fingerprint cancel, field absence, the compliance matrix and retention risk.
- Stored companions only. The half-day's planned people are never credited: a plan is never coverage.
- It is never counted as that person's visit. `visits` stays his own; the calendar shows a separate entry, "7 visits
  with <the manager>", with no AM or PM figure.
- Until that day it had happened on nine person-days, all of them a national, regional or group product manager named
  by a district manager. Four had no other record.

## 2. A regional manager could not record his own day

The owner ruled on 20 October 2026 that he can. The rule asked for the `create` permission, which the Regional Manager
role does not hold (it reads and approves), and the test's regional viewer had `create`, so it stayed green.

- `ownDaySeat` no longer asks `create` of the `RSM` tier. A district manager still needs it.
- The day-activity and day-interview routes ask `read`, and `territoryForDayWrite` decides, as on the manager-plan
  routes. Everyone else without `create` is refused there.
- Visits shows him "Record my day". He logs no visit there, so the visit tiles are hidden and the visit form is not read.
- Never grant him `create`: it would also open visits, lists and validation.

## 3. A colleague's note that names him

Two of his three empty Thursdays were in his reps' own day notes: a scientific event with him, a meeting with him. Such
a day is now a question on `/admin/private-calendar-day-records`, beside the line-training and conference ones.

- `named-in-note-rules.ts` reads the note by rule, never by the AI: a manager of the writer's own line or the Training
  Manager; first name with another of his names, or first name alone straight after "Dr" when nobody else on the line
  answers to it. Names are compared by their consonants, so English and Arabic spellings meet.
- The question says "seem to name": a first name after "Dr" can be a customer who shares it. A note of half a day says
  so, because a ticked day covers the whole day.
- It covers nothing until the Super Admin ticks the day (his 28 November ruling). A ticked day is a confirmed day
  record under the colleague's name (`origin = rep_named`), an unticked one is declined and never asked again.
- The first run asked about four managers on six days.

## 4. An empty Thursday charged as a whole day

Thursday is a morning for regional, national and product managers and for the Training Manager (owner, 2026-11-01), and
weighs half everywhere else in the deductions (owner, 2026-08-02). The daily "No records" check charged them a whole
day. `thursdayIsAMorning` (`no-records-select.ts`) now charges half. An office employee's Thursday stays whole.

## 5. Unpaid leave on a day that also holds work

The rule that leave and work on one day is never charged unattended (owner, 2026-08-03) lived only in the old CRM's
leave path. An approved unpaid leave in the HR system was charged with nothing said, though the rep had ten visits that
day. `leaveDaysAlsoWorked` (`connectors/vacation.ts`) names the day on the row and marks it `requires_review`. It drops
no day and changes no amount. Whole-day leave only: on a half-day leave the other half is meant to be worked.

Daily Deductions prints one line a person and kept the first leave's reason alone, so a second leave's remark was lost.
Remarks about a day now travel as `evidence.dayNotes` (`day-notes.ts`) and the line prints each once.

- A remark belongs to its day: when the page and the release split the line into single days, `reasonForDay` prints it
  on that day alone.
- The Head Office merge of two calendar months (`mergeCycleDrafts`) keeps both halves' remarks.
- A row already collected is skipped by its key, so `restateDayNotes` (`service.ts`) rewrites its words, evidence and
  review flag in place: never the days or the amount, never a decided row, never one a payroll holds.

## Left as it is

- A regional or national manager's empty **Saturday** is not charged by the "No records" check, though his plan keeps
  Saturday. Charging it would add money, so it is the owner's to decide.
- About 20 July to October rep days hold old-CRM GPS check-ins with no visit report. That app ended on 5 November.

Pinned by `tests/deductions-work-evidence-gaps.test.ts` and `tests/phoenix-crm-dm-records-his-day.test.ts`.
