# Phoenix CRM — the clinic's own sign gives its days

Owner, 25 December 2026: *"if a doctor signboard is opposite what the rep added by his hand, so trust the
signboard. And if المواعيد is added from the dashboard, from the signboard by the system, not by the rep, then
it is fixed and he can't change it … It is open when he adds it by hand. But since we can catch it from the
signboard, then it is fixed and he can't change it or remove it."*

## What happens

1. A clinic's photo is read once, as before (`signboard-check.ts`). When the sign names its doctor (`match`),
   the days and hours in the words already stored are read by rule: `readSignTimetable` and
   `timetableOnHisSign` in `src/lib/phoenix-crm/sign-timetable.ts`. No photo is read again and no AI is asked.
2. They replace the rep's ordinary week whole (`timingsFromSign`). His Ramadan hours stay. When the sign gives
   days and no hours, his hours stay and a new day takes the hours he keeps most days.
3. The place is marked in `phoenix_crm_places.sign_timings`. While the mark holds days, the trigger
   `phoenix_crm_places_sign_days` refuses any write that would change them (`phoenix_crm:sign_days_fixed`).
   `phoenix_crm_set_sign_timings` is the only door, and it writes the list event `place_days_from_sign` with the
   days as they were.
4. The same clinic on another line's list follows: a copy made later takes the mark from its source, a copy
   made before is written with it.
5. The rep's clinic page says "Days and hours from the clinic's own sign." His form shows them with nothing to
   press; the Ramadan hours, the clinic's name and any hours the sign does not give stay open. Nobody is told.

It hangs in `recordPlaceSignboard`, so the door, the hourly re-read, the night pass and the re-read script all
set the days. The retaken photo keeps its own reading, so `retakeSignboard` calls it itself.

## Only doctors' own clinics

PM customers with a place of their own. A customer seated in a building follows the building's timetable, and a
hospital account has no doctor's sign.

## What is left alone, and why

A wrong lock is worse than a miss, so an uncertain sign gives nothing and the rep's days stand: two branches,
two doctors, Ramadan hours, a list cut by the frame, a day with other hours ("daily, except Thursday from 12 to
3"), "Saturday – Thursday" with no "from", a leave notice, the day he operates, a booking or emergency line, two
of his signs that disagree, a neighbour's plate. On a sign read only in part: Thursday off with Friday open (a wire hid
"and Friday"), a word lost beside the days off, half of a plate that carries two clinics. A label with other days stuck
on the plate, or a paper the edge of the photo cuts, gives nothing either. The cases are in
`tests/phoenix-crm-sign-timetable.test.ts`; 303 photos were compared with their reading on 25 December 2026.

A plain "daily" is Saturday to Thursday. Friday joins only when the sign names another day off, gives Friday
hours, or the rep had saved a Friday himself.

🔴 **Words cannot show a paper stuck over the print.** One sign reads "daily except Friday" under a handwritten
label with three days. So a person's look at the photo is `how: "photo"` and no later reading of the same photo
replaces it (`signMayWriteDays`).

## By hand

- **A sign read wrong:** `setDaysFromSign({ placeId, sign, how: "photo", actorHrId })` with the days on the photo.
- **Give the days back to the rep:** `releaseSignDays({ placeId, actorHrId })`. The days stay, the lock goes, and
  the same photo never takes them again.
- Both are in `src/lib/phoenix-crm/server/sign-timings.ts`; run with `node scripts/run-ts.mjs --env`.

🔴 The event is `place_days_from_sign`, never `place_updated`: that one counts as the newest decision about where
a place is (`PLACE_STANDING_EVENTS`), and a system row of it would lift a Super Admin's lock on the place.
