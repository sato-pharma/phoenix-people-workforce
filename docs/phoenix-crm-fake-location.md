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

A fourth visit was sent with the phone's clock moved back 35 hours. **Phoenix filed it at the real day and hour**: the
server's clock dates a visit, and the phone's error is stored beside it (`device_skew_minutes`).

## How a sign is written

🔴 A flag costs a rep a question. A refusal costs him a visit he made. So a sign is written only when it has been
replayed on every real visit on record and touches nobody honest. On 36,570 visits by 109 people between 1 October and
25 December 2026, the signs refuse 1,104, and every one belongs to seven people.

Two ideas were measured and left out: a position equal to the customer's own saved point (it catches none of the proven
cases and refuses one person nothing is proven about), and an error of exactly 3 m (the commonest honest figure in Chrome).

The page now also sends altitude, heading, speed and how many different points the phone gave
(`src/lib/phoenix-crm/reading-marks.ts`), stored on every visit in `phoenix_crm_visit_capture_provenance.reading_marks`.
**The next sign is counted there first**: compare the marks of honest phones with those of the apps, then write it.
