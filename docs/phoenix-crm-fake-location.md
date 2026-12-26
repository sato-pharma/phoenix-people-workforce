# Phoenix CRM: a fake location is refused

Owner, 25 December 2026. Asked what a visit sent with a fake location should do, he answered: *"REFUSE IT AND SENT ME A
NOTIFICATION AND EMAIL AND IN APP ALL DETAILS"*. It replaces, for the signs below only, his ruling of 25 September
2026 that a spoofed capture saves in silence.

On 26 December he set out what follows a refusal, in his own words, mostly in Arabic. In English: when the rep tries to log
with a fake-location app, the visit is first blocked and a message names the app he is using and tells him in Arabic that the
visit is blocked and went to HR only, and that a second try will go to HR and his direct manager. The third goes to HR, the
district manager and the National Sales Manager, on a report named Suspicious, with the visit and all its details. The same
night he added that the app's name is in English and every sentence after it in Arabic, and that a screenshot of the person's
screen is taken and saved in the admin account.

## What happens

1. Before anything is saved, the position is judged (`judgeFakeLocation`, `src/lib/phoenix-crm/fake-location-rules.ts`).
2. A fake one is refused, and the tries are counted (`server/fake-location-attempts.ts`): the person's own, whatever the
   customer, the day or the app, and never started again. A press the phone sends twice is one try. A step up follows a
   warning he could read: a visit pressed before the last refusal and kept without signal keeps that refusal's number, so
   three kept visits arriving together are three first tries, each told to HR, and the next one after them is the second.
3. The person reads the app's name in English, then in Arabic that the visit was blocked, who it went to, and what the next
   try does (`fakeLocationRefusalText`). It promises only what happens: with no manager in the seat above, or a team that has
   not started, no manager is named.

   | Try | Told | How |
   | --- | --- | --- |
   | First | HR | Telegram, in-app and phone, then email |
   | Second | HR and the direct manager | the manager: in-app, Telegram, phone |
   | Third and after | HR, the direct manager and the National Sales Manager | the same |

   HR is the Super Admin, and is told at once of EVERY try, however many (owner, 26 December 2026: *"at once a visit is
   tried to be logged by those apps immediately I receive a Telegram"*): the Telegram leaves first, at any hour, and the
   email follows it. A manager is told once a customer a day after the third; every try is still on the report.
4. The refusal is kept in `phoenix_crm_refused_readings` (`fake_location`) with its number, who was told and every detail the
   notice said: who, where, which customer, when, why, the position with a map link, the last normal position before it,
   the phone, the products and the comment.
5. The page photographs itself, as it already did for every refused request, and the picture is filed with that refusal. It
   is taken at every try and is never removed. 🔴 It is a picture of Phoenix's own page: a browser cannot photograph the
   rest of the phone, nor which apps are open.
6. **Suspicious** shows it all: HR every try with the picture (`/admin/phoenix-crm/suspicious`), a manager only the tries that
   were sent to them, without it (`/employee-portals/suspicious`). It has no button and decides nothing.
   Whether the person said a manager was with him, and who, is HR's alone too: a manager's notice and report leave out
   both rows (owner, 26 December 2026).
   🔴 A manager's copy begins on 26 December 2026. Owner, that day: *"don't show any historical for district managers. Show it to
   me … starting from today, any usage will appear to them, but before today, only appear to me"*. Asked about the first
   attempt, he kept his three steps: a manager reads from the second. The visits saved before Phoenix refused them, and ruled
   out by him, stand below on his page alone, person by person (`server/suspicious-history.ts`).

A refusal from before 26 December has no number and is never counted, because the person had not been warned. Production held
none on that day.

It is asked on a visit, on the three doors that fix a place (a customer's, his second, a polyclinic's building) and on
"I started working": a fake place would make every later visit there read as right.

The start of work was added on his word the same day: *"refuse a fake location on 'I started working' too and also send
telegram to me and show him the app name he uses"*. Nothing is saved and no manager is told that he started; the rep reads
the app's name and the same Arabic steps, HR is told at once, and the try counts with his visits, one count a person. The
button sends what the phone said beside the position, as a visit does, because that is what names the app. Before it went
in, the rule was replayed on all 2,373 starts since 3 October: 82 would have been refused, from seven people the same
rule refuses on a visit: six whose visits were ruled out as fake, and one whose positions come back to the last digit on
other days. Nobody else's would have been.

On a place the photo's own reading is judged beside the pin, because the place is fixed on the photo's. A test account is never refused (13 December 2026). A history that
cannot be read refuses nobody. A press the phone sends again after its visit was saved is answered with that visit.

Not asked: the optional pin a manager puts on a visit of his own, and a pharmacy's pin. Both are records, never what a
visit is measured against.

## The requests about that customer

Owner, 26 December 2026: *"if any marketing request or direct order have a customer which is used by fake app by rep held
this marketing request to admin he can release or cancel"*, and *"but of course show why held to admin"*.

- **What holds one.** A visit ruled out for a fake location, or a try Phoenix refused, by any rep, on the customer the
  request is about. A marketing request is about its customer. A direct order is about the doctor its pharmacy was
  registered for, the customers linked to that pharmacy, those validated at it, and the customer of the campaign it came
  from. The same doctor on several lists is one doctor.
- **When.** As a request enters approval, and at once for those already in approval when a try is refused, a visit is ruled
  out, or a marketing customer is linked to his CRM record. A request already approved is not touched, and a reversal of an
  order is never held.
- **What happens.** Nobody can approve, reject or return it: the database refuses, whoever sends the decision. The request
  itself does not move. The administrator is told in Phoenix, on Telegram and on the phone, and finds it on **On Hold**
  (`/admin/approvals/on-hold`) and at the top of the request's own page: who, at which customer, how many visits and tries,
  and when. Everybody else reads only that it is on hold with the administrator.
- **Release** puts it back exactly where it was, approvals already given included, and tells whoever holds its current step.
  It answers for what was on record that day; a new fake location holds it again.
- **Cancel** ends it and asks for a reason, which only the administrator reads. The requester is told that the administrator
  cancelled it, never why.

Not covered: a marketing customer nobody has linked to the doctors' list, and an order whose pharmacy is linked to no
customer. On 26 December 2026 that was 11 of the 26 marketing requests in approval, and all but 16 of the 213 pharmacies
that had ordered. None of the requests open that day was held.

Code: `src/lib/approvals/fake-location-holds.ts`, `fake-location-hold-decision.ts`; database:
`20261226054939_fake_location_request_holds.sql`; rule: `.claude/rules/fake-location-holds.md`.

## The test that led to it

Three fake-location apps were run on an Android phone, signed in as a test account: FakeTraveler 2.3.2, GeoJoystick
0.1.5 and Mock Location 0.2.3. One visit was sent with each, and **all three saved**. In none of them had the browser's
own location reader been replaced, so the check of 16 October 2026 could not see them.

On 26 December the apps people download most were run too, and what each hands Chrome was read on a probe page (no
visit was sent). "First try" is what one reading alone says; "later" is what the signs that need a history say.

| App | Error | Altitude | Heading | Speed | The point | First try | Later |
| --- | --- | --- | --- | --- | --- | --- | --- |
| FakeTraveler 2.3.2 | typed, 3 m | exactly 3 | exactly 1 | exactly 0.01 | the same | refused | refused |
| Fake GPS by ByteRev 5.8.2, 5.9.1, 5.10.1 | exactly 1 m | exactly 65 | exactly 0 | none, or 0 | the same | refused | refused |
| the same with its error set to 0 | exactly 0 m | exactly 65 | exactly 0 | 0 | the same | refused | refused |
| GPS Emulator 3.01 | exactly 1 m | 0 | 0 | 0.0278 | the same, 32-bit | refused | refused |
| Fly GPS 7.2.7 | 1 or 3.9 m | 0 | 0 or none | none | the same | saved | refused if it repeats |
| Fake GPS Location Professional 1.93 | 4.35 to 7.35 m | 99 to 102 | changes | 0.01 to 0.93 | the same | refused | refused |
| GeoJoystick 0.1.5 | 3 m | typed | 0 | 0 | the same | saved | refused if it repeats |
| Mock Location 0.2.3 | 3.9 m | typed | none | 0 | the same | saved | refused if it repeats |
| Fake GPS Location by Lexa 2.0.7, 2.1.2 | 1.2 to 6 m | 42 to 47 | none | 0.002 to 0.03 | moves | saved | saved |
| GPS JoyStick 5.3.4 | 2 to 5 m | about 62 | none | 0 | moves | saved | saved |
| Mock Locations by Dvaoru 1.37.5 | 6 to 14 m, whole | typed | changes | 0 | moves | saved | saved |

"Refused if it repeats" is the same saved point sent on other days: three such points (`repeated_points`), or one of them
on a third day with another error (`same_point_third_day`). The last three move their point a little on purpose, so no sign
written today sees them; none of the eight people's false positions looks like theirs. The phone was a virtual one with
Chrome; nothing was read in Firefox.

A fourth visit was sent with the phone's clock moved back 35 hours. **Phoenix filed it at the real day and hour**: the
server's clock dates a visit, and the phone's error is stored beside it (`device_skew_minutes`).

## How a sign is written

🔴 A flag costs a rep a question. A refusal costs him a visit he made. So a sign is written only when it has been
replayed on every real visit on record and touches nobody honest. On 36,570 visits by 109 people between 1 October and
25 December 2026, the signs refuse 1,117, and every one belongs to eight people. GPS Emulator's own sign, the 32-bit
point, was also asked of every place, photo, refused try and day start: about 80,000 positions, 587 with it, three people.
🔴 A replay read through the API sees none of them: it hands a coordinate back cut to 15 digits. Ask the database itself
(`lat = lat::real::float8`).

Three ideas were measured and left out:

- a position equal to the customer's own saved point: it catches none of the proven cases and refuses one person nothing
  is proven about;
- an error of exactly 3 m: the commonest honest figure in Chrome;
- more than seven decimals on an Android phone: 57 of 61 people on Chrome never send them and every app does, but a Huawei
  phone (HMSCore in its user agent) and a phone reading its GPS chip directly send them honestly, hundreds of times. Beside
  an error of exactly 1 m they are never honest, and that pair is a sign since 26 December.

The page now also sends altitude, heading, speed and how many different points the phone gave
(`src/lib/phoenix-crm/reading-marks.ts`), stored on every visit in `phoenix_crm_visit_capture_provenance.reading_marks`.
**The next sign is counted there first**: compare the marks of honest phones with those of the apps, then write it.

## The three signs of 26 December

Owner, 26 December 2026, shown four more people whose positions were not where they stood: *"refuse these signs too"*.
Each was replayed first on every position on record since 15 September: 61,720 of them from 111 people, visits, starts of
work, places, place photos and refused tries together, each judged on the history it would have had at that moment.

| Sign | What it says | Refuses on record | Whose |
| --- | --- | --- | --- |
| `app_fake_gps_professional` | the phone says it moves, 97 to 104 m up, while ten readings or more give one point | 5 | two people |
| `one_metre_long_point` | an error of exactly 1 m on a coordinate of more than eight decimals | 667 | seven people |
| `same_point_third_day` | one point to its last digit on a third different day, with another error, under 50 m | 26 | two people |

Together they refuse 57 positions that no older sign did, and every one belongs to somebody whose visits were already ruled
out or who had been shown to him that day. The honest cases that sit beside each line, and set it:

- **A held point is not enough.** Two reps' phones hold one point at about 100 m and say a speed of exactly 0. A phone reading
  its GPS chip directly may say the same, so speed 0 is not refused. One of the two is refused by the third sign anyway.
- **Exactly 1 m, or long coordinates, are each honest alone.** Of 11,800 visits with long coordinates by 48 people, no
  honest one claims less than 1.5 m.
- **A point from the phone's memory comes back with its error.** One honest rep's point stands on four days, always at 8.6 m.
  So the error must change by more than 0.2 m; a saved error is rounded to a tenth and the one at the door is not, and
  compared exactly they would have refused that rep on 7 December.

A comment in the rule used to say that lowering `repeated_points` to two would refuse an honest hospital round. That round was
not honest: the same two hospitals' points had come back on six days and on three. `same_point_third_day` refuses it.

What none of them sees: an app that moves its point a little on purpose, and one phone's 436 visits since 17 October whose
point holds still but whose errors look ordinary. Those are evidence for a person to read, not a refusal.

To replay a new idea: `~/.claude/scripts/false-location-audit/signs-replayed.ts`, run from the checkout that holds it.

## The visits from before Phoenix refused them

Owner, 26 December 2026: *"Leave them out"* of the KPIs. `phoenix_crm_visits_left_out` holds the visits he ruled out, one row
each, with the reason and who ruled it. A visit on it is in no call rate, coverage, frequency or any other figure that asks
`counts_in_kpi`, and out of Phoenix Ranks only when its row says so. It keeps no plan, stands in no Weekly Sheet and in no
visits-by-day count. Asked about the double visits that name a manager, he chose **"Count for nobody"**: the manager's own
figure loses them too. The visit itself stays where it is: attendance,
deductions, trip evidence and pay read what they read before. The table was created empty. His word that night: the visits go on it
once the change is live, and out of Phoenix Ranks too. Deleting a row puts the visit back. Rule: `.claude/rules/crm-kpis.md`.

Later that day he said it again for the 73 found by the audit (AI-0029 57, B-139 10, B-136 4, B-108 2): the same point back on
another day, one point that never moved at about 100 m, or an error of exactly 1 m in a long number. The list then held 1,173.
