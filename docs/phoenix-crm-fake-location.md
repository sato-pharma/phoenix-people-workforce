# Phoenix CRM: a fake location is refused

Owner, 25 December 2026. Asked what a visit sent with a fake location should do, he answered: *"REFUSE IT AND SENT ME A
NOTIFICATION AND EMAIL AND IN APP ALL DETAILS"*. It replaces, for the signs below only, his ruling of 25 September
2026 that a spoofed capture saves in silence.

## What happens

1. Before anything is saved, the position is judged (`judgeFakeLocation`, `src/lib/phoenix-crm/fake-location-rules.ts`).
2. A fake one is refused. The person reads one sentence about the phone's location, never the reason.
3. The refusal is kept in `phoenix_crm_refused_readings` (`fake_location`, with `fake_signs`, `user_agent` and
   `reading_marks`). The Super Admin reads it on Refused readings. Nobody else is shown it.
4. The Super Admin gets one notice per person, customer, kind of capture and day: in-app, by email, on Telegram and on the phone. It
   says who, where, which customer, when, why, the position with a map link, the last normal position before it, the
   phone, the products, the comment and how many times in 30 days.

It is asked on a visit and on the three doors that fix a place (a customer's, his second, a polyclinic's building): a
fake place would make every later visit there read as right. On a place the photo's own reading is judged beside the
pin, because the place is fixed on the photo's. A test account is never refused (13 December 2026). A history that
cannot be read refuses nobody. A press the phone sends again after its visit was saved is answered with that visit.

Not asked: the optional pin a manager puts on a visit of his own, and a pharmacy's pin. Both are records, never what a
visit is measured against.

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
| Fake GPS Location Professional 1.93 | 4.35 to 7.35 m | about 99 | about 300 | 0.01 to 0.08 | the same | saved | refused if it repeats |
| GeoJoystick 0.1.5 | 3 m | typed | 0 | 0 | the same | saved | refused if it repeats |
| Mock Location 0.2.3 | 3.9 m | typed | none | 0 | the same | saved | refused if it repeats |
| Fake GPS Location by Lexa 2.0.7, 2.1.2 | 1.2 to 6 m | 42 to 47 | none | 0.002 to 0.03 | moves | saved | saved |
| GPS JoyStick 5.3.4 | 2 to 5 m | about 62 | none | 0 | moves | saved | saved |
| Mock Locations by Dvaoru 1.37.5 | 6 to 14 m, whole | typed | changes | 0 | moves | saved | saved |

"Refused if it repeats" is `repeated_points`: the same saved point sent on another day, three points or more. The last
three move their point a little on purpose, so no sign written today sees them; none of the eight people's false
positions looks like theirs. The phone was a virtual one with Chrome; nothing was read in Firefox.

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
  phone (HMSCore in its user agent) and a phone reading its GPS chip directly send them honestly, hundreds of times.

The page now also sends altitude, heading, speed and how many different points the phone gave
(`src/lib/phoenix-crm/reading-marks.ts`), stored on every visit in `phoenix_crm_visit_capture_provenance.reading_marks`.
**The next sign is counted there first**: compare the marks of honest phones with those of the apps, then write it.
