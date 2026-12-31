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
| Fly GPS 7.2.7 | 1 or 3.9 m | 0 | 0 or none | none | the same | refused since 26 December | refused |
| Fake GPS Location Professional 1.93 | 4.35 to 7.35 m | 99 to 102 | 300 to 318 | 0.01 to 0.52 | the same | refused | refused |
| GeoJoystick 0.1.5 | 3 m | typed | 0 | 0 | the same | refused since 26 December | refused |
| Mock Location 0.2.3 | 3.9 m | typed | none | 0 | the same | saved | refused if it repeats |
| Fake GPS Location by Lexa 2.0.7, 2.1.2 | 1.2 to 6 m | 42 to 47 | none | 0.002 to 0.03 | moves | by its length | by its length |
| GPS JoyStick 5.3.4 | 2 to 5 m | about 62 | none | 0 | moves | by its length | by its length |
| Mock Locations by Dvaoru 1.37.5 | 6 to 14 m, whole | typed | changes | 0 | moves | by its length | by its length |

"Refused if it repeats" is the same saved point sent on other days: three such points (`repeated_points`), or one of them
on a third day with another error (`same_point_third_day`). The last three move their point a little on purpose. "By its length" is
`long_android_point` ("The length of the number", below), which needs a phone that has saved three ordinary visits. The phone was a
virtual one with Chrome; nothing was read in Firefox.

A fourth visit was sent with the phone's clock moved back 35 hours. **Phoenix filed it at the real day and hour**: the
server's clock dates a visit, and the phone's error is stored beside it (`device_skew_minutes`).

## How a sign is written

🔴 A flag costs a rep a question. A refusal costs him a visit he made. So a sign is written only when it has been
replayed on every real visit on record and touches nobody honest. On 36,570 visits by 109 people between 1 October and
25 December 2026, the signs refuse 1,117, and every one belongs to eight people. GPS Emulator's own sign, the 32-bit
point, was also asked of every place, photo, refused try and day start: about 80,000 positions, 587 with it, three people.
🔴 A replay read through the API sees none of them: it hands a coordinate back cut to 15 digits. Ask the database itself
(`lat = lat::real::float8`).

Two ideas were measured and left out:

- a position equal to the customer's own saved point: it catches none of the proven cases and refuses one person nothing
  is proven about;
- an error of exactly 3 m: the commonest honest figure in Chrome.

A third, the length of the number, was left out on 25 December and is a sign since the evening of the 26th: "The length of the
number", below.

The page now also sends altitude, heading, speed and how many different points the phone gave
(`src/lib/phoenix-crm/reading-marks.ts`), stored on every visit in `phoenix_crm_visit_capture_provenance.reading_marks`.
**The next sign is counted there first**: compare the marks of honest phones with those of the apps, then write it.

## The three signs of 26 December

Owner, 26 December 2026, shown four more people whose positions were not where they stood: *"refuse these signs too"*.
Each was replayed first on every position on record since 15 September: 61,720 of them from 111 people, visits, starts of
work, places, place photos and refused tries together, each judged on the history it would have had at that moment.

| Sign | What it says | Refuses on record | Whose |
| --- | --- | --- | --- |
| `app_fake_gps_professional` | the phone says it moves, 97 to 104 m up, while ten readings or more give one point. These five are LocaEdit's, and it is another two people's app ("The apps found after his list") | 5 | two people |
| `one_metre_long_point` | an error of exactly 1 m on a coordinate of more than eight decimals | 667 | seven people |
| `same_point_third_day` | one point to its last digit on a third different day, with another error, under 50 m | 26 | two people |

Together they refuse 57 positions that no older sign did, and every one belongs to somebody whose visits were already ruled
out or who had been shown to him that day. The honest cases that sit beside each line, and set it:

- **A held point is not enough for this app's name**: a height near 100 m, a direction and an error of 4 to 25 m stand beside it.
- **Exactly 1 m, or long coordinates, are each honest alone.** Of 11,800 visits with long coordinates by 48 people, no
  honest one claims less than 1.5 m.
- **A point from the phone's memory comes back with its error.** One honest rep's point stands on four days, always at 8.6 m.
  So the error must change by more than 0.2 m; a saved error is rounded to a tenth and the one at the door is not, and
  compared exactly they would have refused that rep on 7 December.

A comment in the rule used to say that lowering `repeated_points` to two would refuse an honest hospital round. That round was
not honest: the same two hospitals' points had come back on six days and on three. `same_point_third_day` refuses it.

What none of these three sees is an app that moves its point a little on purpose, and B-136's visits since 17 October, whose point
holds still but whose errors look ordinary. The next section is for both.

To replay a new idea: `~/.claude/scripts/false-location-audit/signs-replayed.ts`, run from the checkout that holds it.

## The length of the number

Owner, 26 December 2026: *"find any other app we didn't yet try ... until all your question and all your gaps regarding this matter
is closed."* The gap was the app that shakes its point: its height, error and speed look like a phone's, and nothing refused it.

What it cannot copy is how a phone writes a position. Android's own location service hands Chrome seven decimals; the position an app
makes up reaches Chrome as the app holds it, with fourteen or more. The shaking ones do it too. Two things have seven or fewer: a
place typed or searched for, and an app that keeps its point as a 32-bit number, which has its own sign.

**The error says the same, and closes the first of the two.** Android gives the error in three decimals (13.038 m, handed over as
13.038000106811523) and an app in a dozen (5.697088241577148 m). Of 401 visits from Chrome on Android that carry what the phone said, by
50 people, 396 keep to three. The five that do not are all made up, three of them LocaEdit's at a place with seven decimals. The tablet's
own Chrome keeps to three with Google's location accuracy switched off as well. The height was measured and left out: two honest
phones write it finer.

| Visits logged from Chrome on Android, 12 October to 26 December 2026 | People | Visits | Longer than seven decimals |
| --- | --- | --- | --- |
| All of them | 75 | 22,568 | 1,205, all from nine people already caught |
| B-136, logged beside a manager | | 49 | 7 |
| B-136, logged alone | | 476 | 434 |

The 25 December reading of the same figures was wrong. It took one phone's hundreds of long positions for a phone that reads its GPS
chip directly. That phone was B-136's, and beside a manager it writes seven decimals like everybody's.

`long_android_point` therefore refuses a position when all of this is true:

- the page says it is Chrome on Android. An iPhone, a Huawei, Firefox and a computer write long numbers honestly, always;
- the page itself read the position, so one out of a photo's file is never judged, and its error is under 1,000 m: a phone set to
  share only its approximate place is long and honest, always at 2,000 m;
- one coordinate is finer than seven decimals, or the error is finer than three. 🔴 **Measured, never counted**: a phone multiplies its seven decimals out, and 14 honest
  visits carry a stray digit in the fifteenth place, such as 30.044398300000003;
- 🔴 **the same phone has saved at least three ordinary positions before.** A new Huawei can call itself plain Android, and it has
  none. The phone is known by its browser's own id, which every form sends since that evening (`locationReaderPayload`);
- 🔴 **fewer than five other people's phones began to write long numbers in the last three days.** The length is Google's to change,
  and the day it does, every phone would be refused at once. Then the sign stands down by itself, the visits are saved, and the log says
  `phoenix_crm_long_point_stands_down`.

The database answers the last two in one question (`phoenix_crm_long_point_facts`), asked only when a long position arrives, so an
honest visit never waits for it. Unread is "no". A phone with no history is not refused: from three such saves on, HR is told
(`long_points`, "The patterns").

## The apps of his list, and the sign that needs no name

Owner, 26 December 2026, with a file of 31 fake-location apps: *"Install them all and train yourself on all of them."* Four had
been run on the virtual phone the night before (the table above). Twenty-one more were installed from Google Play on a real Android
13 tablet, in a space of their own that was deleted afterwards, and their code was read. Fourteen of them were made to fake a
position there; the other seven open only for a buyer or an advertisement, or share a code already seen.
"Chrome" is what the probe page received; "Android" is what the tablet's own location service held; "code" is read from the app.

| App (Google Play id) | Error | Height | Direction | Speed | The point | Read from | First try |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Fake GPS Location Spoofer (com.incorporateapps.fakegps.fre) | 1.2 to 1.7 m | 107 | 0 | 0 | the same, or shaken by its own switch | Chrome | refused, named |
| Location Changer (com.locationchanger) | 1 m | 0 | none | 2.7778 | the same | Chrome | refused, named |
| VPNa (com.xdoapp.virtualphonenavigation) | 2 m | 55 | 1 | none | the same | code | refused, named |
| Gmocker (location.changer.fake.gps.spoof.emulator) | 0.01 m | 50 | 90 | 100 | the same | code | refused, named |
| GPS Emulator, inside called iMockGo (com.fake.gps.location.changer.spoof.imockgo) | 0.01 m | 50 | 90 | 100 | the same | Chrome | refused, named |
| Fake GPS - GPS Emulator (com.fake.gps.location.turbo.share) | typed, 10 m | typed, 10 | 1 | 0.01 | the same | Chrome | refused, named |
| Fake GPS Location and Joystick (com.appanchor.fakegps) | 5 m | 10 | one figure | 1 | the same | Chrome | refused, named |
| Fake GPS - Mock Location (com.ymwm.simulation.location) | 5 m | 60 | 0 | 0 | the same | Android | refused, named |
| MocPOGO (com.luckydog.mocpogoapp) | 1 m | 0 | 0 | 60 | the same | code: its false place is paid for | refused, named |
| Fake GPS & Joystick (com.electro_tex.fakegps) | varies | varies | none | 5 | the same | code | refused, named |
| Fake GPS Location & Joystick (fake.gps.location) | 5 m | 35 | 0 | 0 | the same | Android | refused |
| Fake GPS Mock Location Changer (com.xmap.bluemap) | 1 m | 0 | the last one | 0 | the same | Chrome | refused |
| Fake GPS: Location Changer (com.exien.fakegps) | 1 m | 0 | 0 | 0 | the same | Chrome | refused |
| Mock Location: Fake GPS Route (com.nan.elsewhere) | 5 m | 0 | 0 | 0 | the same | Chrome | refused |
| Location Changer: Mock GPS (com.aistudio.locationchanger.vxplqd) | 3 m | 15 | 0 | 0 | the same | Chrome | refused |
| GPS Emulator (dev.gpsemulator.app) | 8 m | 0 | 0 | 0 | the same | Android | refused |
| GPS Go (com.thanhtung.gps.go) | 3 m | none | none | none | the same | Chrome | refused |
| Alter GPS (com.mcsedition.altergps) | 4 m | 30 | set | set | the same | code | refused |
| Fake GPS & Joystick by neocode (com.neocode.fakegps) | 1 m | typed, 150 | 0 | 0 | the same | code: an advertisement that never ended | refused |
| Fake GPS Location: Joystick, on the phone "Fake GPS Pro", 6.0.0 (com.gsmartstudio.fakegps) | typed, 1 m | 0 | 0 | none | the same | Chrome | refused |
| Location Joystick (com.locationjoystick.app) | 2.2 to 4.1 m | 70 to 74 | none | 0 or 0.002 | moves | Chrome | by its length |
| GPS Spoofer (com.gpspoofer.app) | varies | varies | varies | varies | moves | code: opens only for a buyer | by its length |

Not run: Fake GPS Go Location Spoofer, Fake GPS Joystick & Routes Go, Fake GPS Pro and Fake GPS GO are paid; GPSMock is not sold in
Egypt; Fake GPS Joystick and Route is offered to older Androids only. Never install a cracked copy of a paid one: it cannot be
trusted on a phone with accounts, and it writes what the bought one writes.

He put two more on the tablet by hand the same evening. Fake GPS Location Spoofer 6.1 is the maker's own file, and the code that fills in
a position is that of the Google Play copy above; this time Chrome received it, seventeen readings. It has a switch that shakes the
point, so it is named by its three figures whether the point holds or not. Fake GPS Location: Joystick, by gsmartstudio, was not on his list; it is on Google
Play, and his file is the maker's own. Its height box does nothing: it writes 0 whatever is typed. Fly GPS writes the same figures, so neither is
named.

**What an app cannot copy is a phone lying still.** Over some fifteen readings the tablet itself, not touched, gave a new point every
time, an error that shrank and no direction. An app gives one point, and beside it figures it fills in or leaves empty. So
`made_up_figures` names no app. It asks for five readings or more in a minute at one single point, an error under 50 m, and one of:

- a height of exactly 0;
- a direction of exactly 0 beside a speed of exactly 0;
- a whole height beside a whole error;
- a height of 97 to 104 m with a direction;
- no height at all beside a whole error under 10 m, which only satellites give, and they always give a height.

Counted on the first 422 visits that carry what the phone said, by 79 people: 344 can be judged, and a point was held on seven,
by four people. All seven stood about 100 m up, where the same people's phones, or a colleague's, read 19 to 88 m the same day. Not one
honest phone held its point at an error under 50 m. One did at 100 m: that is the network's rough answer, and why the line is 50.

🔴 **Two reps' held points were first read as honest**, because a phone that reads its GPS chip directly might say a speed of 0 beside
them. On the afternoon of 26 December the same two phones gave points that move, 58 m and 76 to 82 m up, at the places where they
had said 100 m that morning. For a day the sign refused them with no name; the app is Fake GPS Location Professional (next section).

Replayed that evening on every position on record since 15 September, 62,020 from 111 people: the new signs refuse four that no older
one did, three of one of those two people's visits and one of the other's. Nobody else's.

An app that moves its point a little on purpose passes this sign: Location Joystick, GPS Spoofer, Fake GPS Location by Lexa, GPS
JoyStick and Mock Locations. The length of the number refuses those, and the patterns below are for what is left.

## The apps found after his list

Owner, the same evening: *"find any other app we didn't yet try. Okay, and try it yourself again."* Google Play was searched for every
app that sets a fake location, and the 47 that mattered were fetched and their code read. These were run on the tablet, in Chrome:

| App (Google Play id) | Error | Height | Direction | Speed | The point | First try |
| --- | --- | --- | --- | --- | --- | --- |
| Fake GPS Location Professional 1.952 (com.just4funtools.fakegpslocationprofessional) | 4 to 25 m, in whole steps | 100 give or take 3, kept to its last digit | wanders by itself | 0 standing still | the same | refused, named |
| Fake GPS Location - LocaEdit (com.mobile.fakelocation) | 5 to 7 m | 100 to 102 | 0 to 3 | 0 to 1 | the same | refused, named |
| Fake GPS Location Spoofer by Hope Factory (com.hopefactory2021.fakegpslocation) | 5 m | 0 | none | none | the same | refused, named |
| Fake GPS Go Lite (com.androidsc.fakegpsgo.free), the free sister of the paid one on his list | 2.5 to 3.5 m | 99 to 101 | always 72.3 | under 0.02 | the same | refused, named |
| DS Fake GPS Location (com.discipleskies.mock_location_spoofer) | 2 to 5 m, whole | 135 | none | under 0.3 | the same, 32-bit | refused, named |
| Fake GPS Pro: Location Test (com.krgen.fakegps) | 3 to 12 m | the place's own, give or take 2 | wanders | 0 to 0.3 | moves | by its length |
| Mock Locations (ru.gavrikov.mocklocations), read off Android | 8 m, whole | 0 | 1 | 0 | moves | by its length |

**🔴 The first of them is the app two reps' phones carried.** Its code holds the error Chrome sees between exactly 4 and exactly 25 m, moves it
by whole metres and rests on 4 and on 6. The 437 long positions of B-136 since 17 October run from 4.0 to 25.0, 64 of them at 4 and 41 at 6, and the 37 of
B-139 from 4 to 23. The tablet's Chrome then read what both phones had sent: a height kept to its last digit, a speed of 0, whole errors.
The version of the winter before kept a small speed, which is how the app was first described here.

From their code alone, all of them refused: AnyTo, Dr.Fone and Fake GPS Joystick and Route write VPNa's three figures, and AnyGo and FonesGo
MocPOGO's. Easy Fake GPS Location, Location change - GPS Spoofer and one more carry FakeTraveler's code unchanged, and iAnyGo most of it. FlashGo,
TeleGo, Cartage, MockGPS Pro, Fake GPS & Mock Location Maps, Fake Live Location, Mock Loc and LociSim write whole figures or a height of 0.
The others shake or take what their user types, and the length of the number is what refuses those.

🔴 **Reading the code is not enough.** DS Fake GPS was first read as rounding its point to six decimals. That is the text of its notice; Chrome
receives a 32-bit number, as from GPS Emulator, and would have been told the wrong name. GPS Emulator is named at an error of exactly
1 m, where all 587 such positions on record stand.

Not run: Fake Location by Lerist and Lockito ask for a contract to be accepted first. Lerist's code is locked, so what it writes is not known.

To read a new app: `~/.claude/scripts/false-location-audit/real-tablet`.

## The patterns

Owner, 26 December 2026: *"enhance detecting"*. A sign reads one position. An app that moves its point a little on purpose, or a
computer driving the phone, writes no figure a sign could catch, but several saves of the same person still give it away. After
every visit, every start of work and every blocked try, one database function (`phoenix_crm_find_location_patterns`) looks at that
person's last 14 days for eight patterns, six here and the two of the height in the next section:

| Pattern | What it says | Named between 1 October and 26 December 2026 |
| --- | --- | --- |
| `home_line` | two saves more than 1 km apart, within three days, both arriving from the home internet line this person signs in from at night. One line is in one building | only people whose positions were already proven false |
| `held_point` | one point to its last digit at two different customers within 100 minutes, with another claimed error, three times in 14 days | three people; everybody else at most once |
| `two_number_styles` | one phone that writes ordinary positions and also ones with more than eight decimals and a whole-number error | people already ruled on |
| `one_phone_two_people` | a rep's visits saved from the phone another rep uses for their own | the pairs already shown to him |
| `long_points` | three visits from Chrome on Android with a place or an error longer than Android writes, saved because the phone has no ordinary save to compare with ("The length of the number") | B-136 |
| `still_readings` | two visits on which ten readings or more gave one single point, under 50 m, beside figures that name no app. The lowest of 379 honest visits gave three points | nobody: every one was refused or ruled on already |

Neither of `long_points` and `still_readings` counts a visit already left out of the figures, and `long_points` falls silent when eight other people's phones
write so at once.

`two_number_styles` needs whole-number errors on at least 70% of the long positions, and that line stays: two honest phones write
both ways (AI-0012, long positions that move, 5% whole; AI-0018, a browser that asks the satellites itself, 9 of 16 whole). It
therefore misses B-136 (58% whole), whose fakes are refused by their own figures instead: on 26 December 2026 all four made-up
visits were long and held on one point, and all eight real ones were ordinary and moved.

The first four together name ten people since 1 October, nobody the audits had not already found.

- **They refuse nothing.** A borrowed phone, or a phone of a rare kind, can explain one. HR alone is told, once for each pattern and
  person, by Telegram, in Phoenix and on the phone, and reads them on Suspicious under "Several visits read together". No manager's
  copy has them and the person never learns they exist.
- **The address a save arrives from is recorded since 26 December** (`network_address` on a visit's provenance, a start of work and a
  blocked try), read by the server from the request. Before that day only the few saves that share a sign-in could be placed on a line.
- 🔴 **A visit kept without signal sends itself later, often from home.** In 30 days 157 visits by 56 people arrived more than two
  minutes late. Read by their arrival they would all look like a home line, so `home_line` leaves them out.
- **A blocked try says it too.** When it arrives from the person's own home line, the notice to HR says so
  (`phoenix_crm_is_home_line`). Checked on 29 people: right for all 29 on their own line, and for none on another person's.
- They run after the reply and swallow every failure, so they can never cost anybody a visit.

Code: `src/lib/phoenix-crm/server/location-patterns.ts`; the page: `src/components/admin/location-patterns-view.tsx`; database:
`20261226143145`, `20261226144639`, `20261226184317` and `20261231033059`.

## The height

Owner, 31 December 2026: *"Add height check"*, the morning he asked whether anybody uses an app, *"either Phoenix know the app or an
unknown app"*. Every other check needs the app's name, its figures, or a point that is too still or too long. A phone's height needs
none of them, because an app has to make one up. Two more patterns read it:

| Pattern | What it says | Measured on the visits of 26 to 30 December 2026 |
| --- | --- | --- |
| `made_up_height` | one visit from Chrome on Android with a height written more finely than Android writes one, from a phone that has also written three ordinary ones in the same 14 days | all 8 made-up visits, by four people; none of 2,858 real ones, by 63 people |
| `height_off_ground` | visits to two different customers, each over 60 m from the height other people's phones read there | one of the four people, both visits; nobody honest |

**How it is written.** Android's location service hands Chrome a height as a 32-bit figure or with at most three decimals. An app
that shakes its height keeps the full 64-bit figure, such as 100.00665036864511. 38.4 can arrive as 38.400000000000006, so a short
decimal has a small margin. An iPhone mostly writes the full figure and Firefox reads the satellites itself, so neither is asked. A
Huawei writes it on every visit and may call itself plain Android, so the phone's own other heights are asked too: one phone writes
one way. The four phones that sent the eight made-up visits had written 35 to 55 ordinary heights beside them.

**Against the ground.** The ground is what other people's phones read within 1.5 km in the same 14 days, at an error under 50 m. Of
3,218 visits that could be judged, 99 in 100 came within 28 m of it. An iPhone counts from the sea and Android from the globe's own
shape, 10 m apart here, so 10 is added to an iPhone's. A visit is off when it stands over 60 m from the middle of three readings or
more, by two people or more, and over 45 m from the nearest of them. A height its own phone calls more than 30 m uncertain is neither judged
nor ground, and somebody else's finely written one is not ground either. The made-up ones stood 73 to 78 m off, the nearest reading 59 m away.
🔴 One honest visit did it too, 106 m under the ground, so two different customers are asked for. A visit with no two other people
near it is not judged.

**What each app writes**, from the readings taken when the apps were run:

| App | Height | Caught by its writing |
| --- | --- | --- |
| Fake GPS Location Professional | about 100 m, a full figure | yes |
| Fake GPS Location - LocaEdit | 100 to 102 m, a full figure | yes |
| Fake GPS Pro: Location Test, whose point moves | the place's own, a full figure | yes, 63 readings of 70 |
| GPS JoyStick, whose point moves | 62 to 68 m, a full figure | yes, 30 readings of 33 |
| Fake GPS Location by Lexa, whose point moves | 42 to 47 m, a 32-bit figure | no; only where the ground is far from it |
| Fake GPS Go Lite | 99 to 101 m, a 32-bit figure | no; only where the ground is far from it |
| the ones with one fixed height (0, 65, 119, 135) | a whole figure | no; only where the ground is far from it |
| the tablet itself, not touched | a short decimal | nothing to catch |

So an app nobody has met is seen when it shakes its height, or when it keeps one height and the person works where the ground is
another. One that copies the ground and rounds the way Android does is not seen by its height, and neither is a phone that has never
written an ordinary one: `long_points` is what is left for that.

- **They refuse nothing** and are told exactly as the patterns above are: to HR alone, once, with the visits and the figure the phone gave.
- `made_up_height` falls silent when eight other people's phones write so within three days, because then Google changed something.
- A visit left out of the figures is neither news nor part of the ground.
- One look takes 0.2 seconds, after the reply.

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

## How sure each mark is

Owner, 27 December 2026: on the Potential summary the visits left out stand in red, *"this visit is not counted because with a
percentage of 95% it is fake"*. The percentage is measured, never chosen. On 27 December 2026 the 39,844 visits logged in Phoenix
with a position, by 96 people, were read once for each mark: how many that carry it were ruled fake, and how many were not. The
share is the first out of both, plus one honest visit nobody has met yet, rounded down, so no mark reads 100%.

| Mark | Ruled fake | Not ruled | Shown as |
| --- | --- | --- | --- |
| an error of exactly 0 m | 515 | 0 | 99% |
| a longer number than an Android phone writes | 1,205 | 0 | 99% |
| an error of exactly 1 m | 591 | 12 | 97% |
| the same point, to the last digit, on different days, under 50 m | 283 | 8 | 96% |
| one point that never moved, at the app's own height | 7 | 0 | 87% |

A visit often carries more than one mark; it is read by the reason kept with it, so its own share is at least this. The last mark is
low because only seven visits carry it, not because one of them was honest. The page says the percentage and never the mark: the mark
teaches the next person what to avoid. A reason with none of these marks is shown with no figure.

Shown to the CEO, the Marketing Manager, the product people, the regional and national sales managers and the Super Admin; never to a
district manager or a rep. One a manager was on is shown as fake to the Super Admin, the CEO and the Marketing Manager alone; the others
see that visit marked only "Not counted" (`leftOutSight`). When a new kind of reason is added, count it the same way and add its row here and in
`src/lib/phoenix-crm/fake-visit-share.ts`.
