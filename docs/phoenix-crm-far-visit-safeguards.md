# Phoenix CRM — the four far-visit safeguards

**Decided by the owner on 10 November 2026**, after one rep spent a working day refused at a doctor's door.
He asked *"how to avoid these issues so they never happen again?"* and chose all four answers; for the account
line he chose *"500 m"*. Rules: `src/lib/phoenix-crm/far-visit-safeguards.ts` (pure),
`src/lib/phoenix-crm/server/far-visit-safeguards.ts` (reads and writes). Pinned by
`tests/phoenix-crm-far-visit-safeguards.test.ts`. Migration: `20261110170000_phoenix_crm_far_visit_safeguards`.

## What happened

On 10 November 2026 PD-0005 validated Dr. Dalia Shaker indoors, on a stairwell. With no sky his phone
placed him from nearby Wi-Fi in Moharam Bek, 8.3 km from the clinic in El Raml, and claimed 46 m accuracy.
The photo's reading and the Capture-location pin were the same wrong point to the seventh decimal, so the
two-reading check caught nothing, and 46 m sits inside the place's 250 m line. Five minutes earlier his
visit to Al Hilal Hospital had saved in El Raml: 8.3 km in 5.3 minutes is 93 km/h through a city at midday.

From then on every visit he logged to her was measured against the wrong place and refused as away from the
place: 51 refusals while he stood at her door. Nothing told anybody. The place was moved by hand that
afternoon (Dr. Dalia Shaker and Dr. Suzy Halim, to his 13:06 El Raml reading).

## The four safeguards

| | What | Where |
| --- | --- | --- |
| A | **An impossible reading is refused at validation.** A place reading 3 km or more from the rep's own sharp visit (accuracy 50 m or better) saved in the last hour, at more than 80 km/h, is refused. So is the exact point (the same coordinates to the last decimal) already refused that way in the last 6 hours, because a Wi-Fi guess repeats itself. The rep reads "Your location has not settled yet. Step outside the building…", never a distance or a speed. Filed on the refused-readings board as `impossible_travel`. A photo reading judged impossible beside a good pin is filed too, and the place is saved from the pin. Judged from 10 November 2026 only; no place validated earlier is re-judged. | `judgeImpossibleLocation`, `IMPOSSIBLE_LOCATION_FROM_DAY` |
| B | **A stuck rep raises an alert.** The fifth sharp far refusal (accuracy 30 m or better) within 50 m of the same spot, on the same customer, inside seven visit days (since 11 November), the five spread over at least two minutes (since 23 November), tells the Super Admin and the SFE Manager once: in-app, on Telegram and the phone, never by email. Test seats raise nothing. | `stuckAtOneSpot`, `STUCK_MIN_SPAN_SECONDS`, `notifyStuckRep`, event `far_visit_stuck` |
| C | **Keep the attempt.** After those five, the rep's next visit from the same spot is SAVED as a refused attempt. It counts in nothing (both countable views, `visitCountsInKpi`, the team page, the visit report) and nobody approves it: **Far Visits Held** (`/admin/phoenix-crm/far-visit-holds`, the Super Admin and the SFE Manager only) shows who tried and the map, and decides nothing. A wrong place is moved under Places to re-check on the same page, through the ordinary place move (written reason, 10 characters or more). The rep reads that the visit was rejected, with his own read-only map. A rep who walks somewhere else is refused as before. **Until 9 December 2026 this row read "Hold, don't refuse": the visit waited for the SFE, who could approve it. See "9 December 2026" below.** | `holdInsteadOfRefuse`, `farVisitRefusedByRule`, `phoenix_crm_far_visit_holds` |
| D | **A wider line for an account.** An AM customer (a hospital or a pharmacy account) refuses a rep's visit only past 500 m; a PM doctor's clinic keeps the settings' 300 m. Only the refusal reads it: the visit's own location flag and every board keep 300 m, so nothing already measured moves. | `farRefusalLineFor`, `ACCOUNT_FAR_LINE_METERS` |

C bends the owner's 2026-10-20 rule that a rep's visit past the line is refused; it was his own choice.

## Why these numbers

Measured on production over the 30 days to 10 November 2026: of 12,244 consecutive readings within an hour
of each other (accuracy 50 m or better), 5 pairs implied more than 60 km/h over 3 km or more, one rep's
93 km/h among them. So 3 km and 80 km/h refuse almost nobody honest, and the refusal clears itself within
minutes (8.3 km is reachable again after about six).

Exact-duplicate coordinates are common on honest visits (53 pairs from 7 reps), so "repeats any earlier
point" would refuse honest reps. Only a point already refused as impossible is remembered.

The anchor is always the rep's latest saved visit, never a place pin and never a refused try. A wrong pin used
as an anchor would refuse every honest validation after it.

## The table and the views

`phoenix_crm_far_visit_holds` holds one row per held visit: status `sfe_pending`, `approved` or `refused`,
who decided and when, the try count and the spot. Since 9 December 2026 every row is written `refused` by the
system; `sfe_pending` and `approved` are rows from before that day. Service role only. The row is written before the visit
itself, so a held visit is never counted for an instant. There is no foreign key to the visit for that
reason.

`phoenix_crm_countable_visits` and `phoenix_crm_countable_visits_with_history` leave out a visit whose hold is
not approved, in the same shape as the recording review beside it. Until the first hold row exists, both
views return exactly what they returned before.

The refused-readings reason list gains a tenth value, `impossible_travel`. It may carry `distance_meters`
(to the rep's own visit) and never `place_id`.

The system audit's visit-lifecycle detector expects a held visit to be absent from the countable views
(exclusion `far_visit_held`), and its decision time is read as a fact that changed.

## What does not change

- No saved visit is re-judged and no existing row is touched.
- A visit a manager enters still saves, flagged, at any distance.
- The phone's offline queue keeps its own name, "held visit". This feature is always "far-visit hold" in
  code, so the two never share a word.
- Phoenix CRM sends no email; the alert is in-app, Telegram and the phone.

## Still open on 10 November 2026

Seven other reps refused at one spot that day were never checked.

## 11 November 2026 — the validation audit, and six gaps closed

The owner asked for every validation mistake in Phoenix CRM, its root cause and the gap behind it
("Build all six fixes"). Each number below was read on production that day, real work only.

| What was found | Root cause | What closes it |
| --- | --- | --- |
| 34 active places with a pin and a photo reading more than 250 m apart | The door never compared a capture's two readings | `readingsApartMeters` and `refuseReadingsApart`: a rep's place, a manager's capture and a venue are refused and filed `readings_apart` |
| 26 validated customers with no place (23 by an add approval, 3 stamped by hand on 29 October) | `phoenix_crm_decide_request` stamped `validated_at` whatever had happened to the door since the request was filed | The approval admits to "To validate" when no active place exists; two deferred constraint triggers refuse any other route |
| 39 rep visits since 20 October (12 reps) logged before the customer had a place, past the line of the place he was then validated at (300 m, 500 m for an account), all counting | The far rule lived only in the save | `visitsToHoldBeforePlace`: the re-stamp writes a `before_place` hold before it measures the visit |
| 722 far refusals on 181 places since 20 October; 74 customer-days stopped at two to four refusals | The stuck rule read one day | `STUCK_LOOKBACK_DAYS` = 7 |
| Nobody read any of it until five refusals in one day | No list | Places to re-check on the held-visits page, and three nightly checks |
| 30 active places with no brick | Saved before the seat's own area could reach past the trust radius | `scripts/phoenix-crm-refile-no-brick-places.ts` plans the re-file; a bulk change, applied only on the owner's word |

### Decisions worth keeping

- **The guard is two triggers, not one.** A `WHEN` clause may read `OLD` only on an update, and the update
  must ask only when the stamp goes from empty to set: an edit that carries `validated_at` along must never
  re-judge a customer. Both are deferred, so a function that stamps the customer and inserts the place in
  one transaction passes.
- **The triggers guard a NEW validation only**, so the doors that return a customer who already holds
  the stamp carry the test themselves (`20261111013233`, found by the review of the first file): a
  bring-back (`phoenix_crm_decide_request`, kind `restore`) and the Administrator's undo of a drop
  (`phoenix_crm_reverse_list_request`) put him on the list only while he holds an active place, and
  otherwise in "To validate" with the stamp cleared. His last place can be retired while he sits in the
  Archive, because a rejected venue or review un-validates only an active customer. The nightly check
  (`phoenix-crm-validated-customer-holds-a-place`) reads whatever is left.
- **An add that admitted to "To validate" can still be undone.** The Administrator's undo of an add
  required status `active`; it now accepts `pending` too. Anything that moved the customer since the
  decision is refused earlier in the same function, as before.
- **`phoenix_crm_reverse_list_request` on production was the October file's body with its comment lines
  removed** (md5 `8393e50a…` against the file's `6e7a1837…`). Read the live body before replacing a
  function: a hash that differs from the file is not always a different function.
- **The rep is told his location has not settled** (`READINGS_APART_REFUSED`): what is wrong with the
  capture, never the distance or the check's name, like every other capture refusal. It is not a fifth
  exception to the blind app.
- **A before-place hold leaves the counts**, like every hold (and since 9 December 2026 for good, because
  nobody approves one): the countable views drop any hold that is not approved, whatever its basis. 12 of the 39 visits found on 11 November were double
  visits the rep entered with his manager beside him.
- **Pharmacies are exempt.** A pharmacy is validated by its own pin and holds no place row.
- **Test customers are not a defect.** 1,026 customers marked `is_test` were validated before 21 October
  with no place at all; nothing has validated a test customer without one since. Every count and every
  nightly check filters `is_test = false`.
- **A before-place hold holds only a visit never measured** (`location_flag = 'no_place'`). A moved place
  re-measures every visit, and holding those would un-count work the door once accepted.
- **A seated place is never filed on its own.** A seating copies its venue's location and never resolves
  it again, so the re-file script files the venue once and every seat in it takes that answer.
- **The migration went through `scripts/apply-sql-file.mjs`.** The database connector declined it on
  staging; staging also lacked the 10 November holds table, which was applied there first.

### The three nightly checks

`src/lib/reconciliation/checks/phoenix-crm-places.ts`. The first `holds` since the repair below; the
brick check is `known-open` for the one place left, the readings check for its list:
every validated doctor and account holds a place; every active place holds a brick; no active place holds
two readings that disagree. The third reads the page's own list (`readPlacesToRecheck`), so the page and
the check cannot disagree.

### The data repairs, 11 November 2026

The owner chose "All three" repairs and, for the three hospital accounts, "Back to To validate". Every row
was copied into `phoenix_crm_backup_20261111` first (production has no point-in-time recovery), and each
repair was read back on production.

| Repair | Rows | Read back | Copied aside as |
| --- | --- | --- | --- |
| Validated, on the list, no active place: back to "To validate", with the `customer_pending` event a rejected validation writes (`why = validated_without_place`) | 26 customers: 23 admitted by an add approval, 3 hospital accounts | 0 left; their 46 counting visits count again once each customer is validated | `customers_validated_without_place` |
| Logged before the customer had a place and past the line of it: a `before_place` hold, waiting for the SFE | 39 visits, 12 reps, 12 of them double | 39 holds, none of the 39 in the countable view, the 39 visit rows byte-identical to their copies | `visits_held_before_place` |
| Active with no brick: filed under today's rule, no point moved | 29 places, 6 venues | 1 place left (12.6 km from the nearest brick), 0 venues | `no_brick_places`, `no_brick_venues` |

- **The first two were planned by `scripts/phoenix-crm-validation-repair-plan.ts`**, which asks the app's
  own functions (`placesFor`, `visitAwayFromValidatedPlace`, `visitHeldBeforePlace`) and only writes
  files. A first SQL estimate read 41 visits; two of them were saved while the customer held a place
  since retired, so the save's own far rule had already judged them and they are not held.
- **Six of the 39 are visits to a customer not validated today.** They counted nowhere already; the hold
  is the one the re-stamp would write the day he is validated.
- **No visit row was changed or removed**, so each still proves its worked day for deductions
  (`src/lib/crm/phoenix-work-evidence.ts` reads the base table, not the countable view).
- **The three hospital accounts held 54 visits copied from the old system and one Phoenix visit.** Who
  stamped them validated on 29 October was not found.
- **Nobody was notified by the repair.** The customers sit in each rep's "To validate" list; the holds sit
  on the held-visits page.
- **To undo:** restore the 26 customers' `status`, `validated_at` and `validated_by_hr_id` from the copy
  (the two deferred triggers refuse it while a customer holds no active place); delete the 39 holds still
  `sfe_pending`; set the brick columns of the 35 rows back to null from their copies.

### Still open on 11 November 2026

- Who stamped the three hospital accounts validated on 29 October with no place and no event.
- 59 validated places with an unread signboard or timetable and no review were not traced.
- A before-place hold raises no notice of its own; the SFE finds it on the page and in the nightly check.

## 23 November 2026 — five quick presses no longer hold a visit

**His words:** "Close the gap", answering whether five quick presses should still be enough to put a visit on hold.

**What happened.** On 23 November CN-0009's card showed four doctors as not visited this month, although she
had visited them on 16 November. All four visits had been saved and held as `stuck`, so they counted nowhere. What
the readings show:
- She had saved all four places herself (21 October and 2 November), and had logged visits 8, 23, 85 and 235 m from them before, so the places were right.
- On 16 November she pressed save 37 times between 15:40 and 16:16 Cairo, moving at about 20 km/h, 350–500 m west of the four places.
- Five presses inside 8 to 21 seconds made her "stuck" at each doctor, and the next press was held.

The Super Admin approved the four visits in chat the same day. They now count.

**The gap.** "Stuck" counted five sharp tries at one spot and never asked when they were made. On production that
day, 8 of the 13 stuck holds ever written came from tries under two minutes apart: 7 of them hers (10, 15, 17, 21,
93, 10 and 8 s) and one by AI-0033 (27 s). The other 5 spanned 136 seconds to three days, which is a rep
really coming back to a door.

**The rule now.** The five tries must also be spread over at least two minutes, from the first to the last
(`STUCK_MIN_SPAN_SECONDS = 120`):
- The time of each try is the refusal's own `refused_at` (`loadRecentFarTries`), plus the save's own time for the try being judged.
- A try with no time cannot show a spread, so it is never stuck. Places to re-check reads only the count and the centre, so it is unchanged.
- A stuck spot is preferred over a larger burst elsewhere.

Burst presses are still refused and still filed on the refused-readings board; they just never put a visit on hold
by themselves. The alert (B) and the hold (C) read the same function, so they move together. Pinned by
`tests/phoenix-crm-far-visit-safeguards.test.ts`: the 16 November burst, 119 against 120 seconds, untimed tries,
and the loader reading `refused_at`.

**Still open.** About 89 holds from other reps, and three more of one rep's (17, 18 and 22 November), wait on
**Visits Held for SFE**. They were held under the old rule, and nothing here re-decides them.

## 9 December 2026 — a far visit is refused by default, and the page only shows who tried

His words, 9 December 2026, about `/admin/phoenix-crm/far-visit-holds`, right after he retired Late Visits with
"visists must meet requirmeents to be approved": "And this module, it is by default refused because it is not
meeting the requirement. But you will also keep the same screen and the same map to know who failed trying to submit
our visits. It is by default refused, but we will keep the same screen for me to know their trials. Got me? But by
default refused. No option to approve. No, but no option to approve. It is refused. The screen is only showing me
their trials."

This ends safeguard C as he asked for it on 10 November ("Hold, don't refuse") and the 11 November before-place hold
as a thing somebody decides. From 10 November to 9 December 2026 a held visit waited (`sfe_pending`) for the SFE
Manager or the Super Admin, whose Approve put it into every count. Four visits were approved that way and keep
counting; nothing re-decides them.

- **A hold is refused as it is written.** `writeHold` (five far refusals from one spot, then the next visit from
  it) and `holdVisitsBeforePlace` (a visit logged before the place and found past its line) both write the row with
  `farVisitRefusedByRule`: status `refused`, decided by `SYSTEM`, decided now, and the note "Refused by rule: a
  visit submitted away from the customer's place does not count." The table's own CHECK pairs a decided state with
  who and when, so there is no migration. The page prints the decider as "By rule".
- **Nothing approves one.** The decide route (`POST /api/phoenix-crm/far-visit-holds/decide`), `decideFarVisitHold`,
  the row's Approve, Refuse and "Move the place here" buttons and the count of holds waiting are removed. The one
  update left on the table is the visit's own day (`stampFarVisitHoldDay`).
- **The screen and the map stay**, as he asked: the same rows, the same map of where the rep stood beside the saved
  place, the same filters (the Status choice is gone, since every attempt is refused), and Places to re-check under
  them. The cards read Refused attempts, Reps who tried and Places to re-check. The third column is the Outcome.
- **It is no longer a queue.** Its row left his queue shortcuts (six now, with no number for it) and sits under CRM
  Data Quality as "Far Visits Held". The stuck-rep alert still opens it.
- **The rep is told it was rejected, at the save.** He no longer reads "Saved. This visit counts once SFE approves
  it."; he reads the 28 November rejected note and his own read-only map from the moment the visit is kept. The
  note itself is headed "Visit rejected" in red (`visits-tab.tsx`), never a green "Visit saved" above a sentence
  that says the visit does not count.
- **The Far-Visit Week names no person either.** A kept far visit reads "Rejected, kept as a refused attempt"
  (it read "Rejected by the SFE"), and the "Waiting for the SFE" figure is drawn only for a week that still holds a
  row left waiting from before 9 December, under "Left waiting before 9 Dec 2026". The counts and their keys are
  unchanged (`FAR_VISIT_WEEK_KIND_LABELS`, pinned by `tests/phoenix-crm-far-visit-week.test.ts`).
- **A wrong place is still fixed**, from Places to re-check, which moves the place and changes no visit. A visit
  refused before the place was moved stays refused; the rep logs the next one from the right door.
- **`canDecideFarVisitHolds` keeps its name** (four tests pin it) and is only the gate on who reads the page: the
  Super Admin and the SFE Manager.
- **Readers stay tolerant.** The countable views, `visitCountsInKpi`, the far-visit week and the system audit still
  parse `sfe_pending` and `approved`, because rows from before that day carry them.
- **Never rebuild an Approve for a far visit.**

**The rows waiting that day.** 40 holds were still `sfe_pending` on production (37 before-place, 3 stuck, visits of
20 October to 8 December 2026). They were set to refused by rule at 02:48 Cairo on 9 December 2026, none deleted. A
second pass follows the deploy, for any hold the older code writes in between.

**Pinned by** `tests/phoenix-crm-far-visit-safeguards.test.ts` (a hold is written refused; no decide function,
route or button; the page keeps its map), `tests/owner-queue-shortcuts.test.ts` (six shortcuts) and
`tests/phoenix-crm-far-visit-hold-filters.test.ts`.

## 28 December 2026 — a rejected visit does not use up the day

**What happened.** A rep was rejected at 17:31, about 370 m from a doctor's clinic. An hour later she stood at the
clinic's own door and photographed its sign, and could not log him: the rejected visit was a row like any other, so
the form said "already saved" and the save answered `already_visited`. His words: "Allow second try".

**The rule now.** `phoenix_crm_visits.far_refused` marks a rejected visit. It is set as the visit is saved, and by a
trigger on `phoenix_crm_far_visit_holds` for a visit held later.
- One visit a customer a day holds among the visits that are **not** rejected (`phoenix_crm_visits_one_a_day` is
  partial). An `on conflict` on those four columns must say `where not far_refused`, or it fails.
- The rejected try stays on the rep's day with its map, on Far Visits Held and in the Far-Visit Week, and counts in
  nothing. Nobody approves it.
- The rep is told at the save that he can log the customer again today from the customer's place
  (`FAR_VISIT_REJECTED_SAVE_NOTE`). Today keeps the stop to do, and Add visit offers the customer.
- One rejected visit a customer a day is kept. A later try from the wrong place is refused at the door.
- The Super Admin's missed visit, the calendar's unlogged visits and the Phoenix Camera treat the day as free too.
- Plan against actual counts the planned customer once: the rejected row steps aside when the real one exists. With
  no second try it reads as it always did.

Pinned by `tests/phoenix-crm-far-visit-safeguards.test.ts`.

## 31 December 2026 — a closer line for one rep at one customer

The owner asked for a stricter distance for one rep at one customer only. The 500 m of an account fits a big hospital;
at a small centre it can reach a home, and a visit saved there passes.

- **The row.** `phoenix_crm_rep_customer_far_lines`: the rep, the customer, the metres (50 to 500), who set it. It is
  ended (`ended_at`, `ended_by_hr_id`), never deleted. One line in force a rep and customer. No screen writes it. Who
  has one is in the table, never here: this repository is public.
- **Who sees it.** The rep reads the same sentence as anybody refused, with no distance in it. The people who read refused
  tries (Refused readings and the far-visit week) see the line that refused this one, 150 m for example.
- **What reads it.** `loadOwnFarLines` and `ownFarLineOf`, then `farRefusalLineFor(listType, settings, ownMeters)`: the
  smaller of the two lines. The save asks it for the rep's own visit, and the re-stamp for a visit logged before the
  place. A table that cannot be read leaves the line everybody has.
- **What it switches off, for that rep there alone.** A try the closer line refused raises no stuck alert and keeps no
  refused attempt at the door, and Places to re-check reads neither those tries nor that rep's visits there: it would offer
  the spot the rep stood at as the place's new home. Another rep's tries at the same customer still do all three. A row
  that narrows nothing switches nothing off. A visit logged before the customer had a place is still kept as refused when
  it turns out to be past the line, as for anybody.
- **A customer listed twice** on a territory needs a row for each record, or the second one stays at the usual line.
- **To set one:** `insert into phoenix_crm_rep_customer_far_lines (rep_hr_id, customer_id, max_meters, set_by_hr_id) values (...)`,
  on the owner's word. **To end it:** set `ended_at` and `ended_by_hr_id`. Both act on the next save, with no release.

Migration: `20261231022510_phoenix_crm_visit_line_for_one_rep`. Pinned by section G of
`tests/phoenix-crm-far-visit-safeguards.test.ts`.
