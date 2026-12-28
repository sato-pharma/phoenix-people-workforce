# Phoenix CRM opens with a fingerprint or a face

Owner, 26 December 2026, after nine visits of five accounts were saved from other people's phones, every one signed in with
the account's own password. His design, in Arabic: everything stays as it is and the sign-in is the usual one, *but Phoenix
CRM opens with the finger or the face*. By choice: it asks **every 3 hours**, and a phone that cannot do it is let in **by
him, by name**. Then: *"to avoid adding the fingerprint of himself and his friend, only one fingerprint is approved"*.

**It ships switched off** (`phoenix_crm_settings.lock_mode = 'off'`). Switching it on is his own word, a second time after the
release: *"I ask you before each goes live"*. Since the same evening he can do it himself, on Settings.

## What it proves, and what it does not

- **It proves the phone.** The key is made on one phone and answers only there. A password can be told to a colleague; this
  cannot.
- **It does not prove whose finger it was.** No browser tells that, and the phone's own PIN always stands in for a finger.
  A colleague who knows the PIN, with the rep's phone in his hand, opens it. "Only one fingerprint" is therefore one key a
  person, on one phone.
- **An iPhone copies its keys** to the same person's other Apple devices, so there the phone's own number
  (`phoenix_crm_account_phones`) is asked too. An Android phone keeps the key in its own chip and says so (`device_bound`).
- **An iPhone saves a key only while iCloud Keychain is on.** One that has it off says so itself, and the person asks HR.
- **A browser inside another app** (a link opened in Telegram) usually cannot ask for a finger. The screen says to open
  Phoenix in Chrome, or in Safari on an iPhone.
- Phoenix never receives a fingerprint or a face. The phone keeps the private half and Phoenix the public half.

## Who is asked

Everybody who holds a rep's territory and is signed in as themselves (`crmLockCovers`), an acting district manager who still
holds one included. Never a manager without one, the SFE Manager, the CEO, the Super Admin, his View as Seat, a test account, or anybody on a computer. Three modes: `off`, `named` (a few reps first) and `everyone`.

The **Phoenix Camera** is not asked either (`atTheCamera`): it signs in by itself with no browser to give a finger in, nothing
it sends is ever refused, and every photo waits for the Super Admin before it becomes a visit.

## What the rep sees

| When | What |
| --- | --- |
| The first time | "Open Phoenix CRM", one button. The phone asks to save a key, with the finger, the face or its PIN |
| After that | the same button, once every 3 hours. It comes up when they return to the page, never in the middle of a word, a recording or a photo, and what was typed stays under it |
| Another phone | "HR has to approve this phone", and HR has the question |
| A phone he said is not theirs | "This phone is not approved" |
| A phone that cannot do it | the second button, "It does not open on this phone", which asks HR |
| Taken off the lock while its screen is open | the page itself: the screen goes when they come back to it, or at the next press (`crm_lock_not_asked`) |

Until 27 December 2026 that screen stayed. Phoenix opened from its icon keeps a page for hours and has nothing to reload it, so a rep he had
taken off met the old screen 17 minutes later, pressed it seven times, read "already open for you, reload the page", and reported being blocked.
Over an open page the lock only comes off and never asks for the page again, because what was typed is under it.

It is his own exception to "adding any step to the rep's day needs his word first", and it speaks about the phone, never about
a suspicion.

## Which phone may make the key (`lockStep`)

1. **No key yet:** a phone on the list as theirs, or a new joiner's first phone. Anything else waits for him, however much it
   looks like theirs: a computer names no make, an iPhone never names its model, and 65 of the 70 people with an Android phone
   had one on the list that never said its model (26 December 2026). A colleague who pressed first would have kept the key.
2. **A key on file:** it is asked for that key, and only this phone's own sensor may answer (`transports: ["internal"]`),
   so a phone never offers to borrow the one beside it. An iPhone whose number is not on the list waits for him.
3. **He says "This is their phone"** after the key was made: the next press makes a new key there, and the old one is marked
   `another_phone`. A yes from before the key moves nothing.
   The old phone's pages ask again within 3 hours and its saves stop within 24, so a visit it still holds can leave it.
4. **He says "Not their phone":** its key is marked `not_their_phone`, the sign-in that opened it there ends at once
   (`opened_sid`), and the phone is refused. A cleared browser on it does not start again as a new joiner.

A key is never deleted, only marked. The database holds one live key a person in each place (`slot`, `phoenix_crm_lock_keys_one_live_per_slot_idx`),
and only the person he named has a second place.

## Two phones, for one person he names

Owner, the same evening, about a rep who works with two iPhones: *"make [them] 2 fingerprints"*, and, asked which, *"Allow both iPhones"*.
Everybody else still has one.

- `phoenix_crm_settings.lock_two_phones_hr_ids` holds who. There is no button: it is set from the code, on his word.
- Each phone makes its own key and neither takes the other's away. The second place too is filled only from a phone on their list as theirs.
- The phone is asked for both keys and answers with the one it holds; the opening is written on that one.
- "Not their phone" takes that phone's key alone and frees its place. A third phone waits for him, and his yes to it takes the place of the key used longest ago.
- Taken off the list, only the key used last still opens.

```bash
node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --two-phones <HR ids, the whole list> --apply
node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --two-phones nobody --apply
```

## A phone that never opens

A browser tells the page almost nothing about why. Since 26 December 2026 the phone's own words go to the server's log with the next press
(`phoenix_crm_lock_no_answer`: making or answering, and the browser's error).

**An iPhone with no app to keep the key never asks for a finger.** It opens its own Settings, and the page is left to say why. The first
iPhone pressed 17 times on 26 December 2026. Its page was out of sight for 3 to 22 seconds after almost every press (`activity_events` closes
a page view the moment the page is hidden), and a picture of the screen it was sent to showed why: Settings, General, AutoFill & Passwords,
with Google alone under "AutoFill from". Apple's own Passwords was not in the list. The screen therefore names every switch, in the iPhone's own menu names
(`iphoneSavingSteps`): Passwords on, installed from the App Store if it is missing, then Sync this iPhone. Two iPhones have opened
the lock since 27 December 2026; another was still refused after these steps, see the end of this part.

An iPhone is also asked for its key exactly as the sign-in asks (`residentKey: "required"`), because five iPhones had saved one that way. It was
not the reason: the same iPhone was asked that way at 23:31 and still went to Settings.

**An Android phone is told a finger or its PIN, never the face** (28 December 2026). The screen said "the fingerprint or the face" to every
phone. A rep's OPPO (CPH1989) was asked for the key about ten times in seven minutes with the face, and the phone itself said no each time
(`making: NotAllowedError`). It opened at 17:08, minutes after the words "not the face, a finger or the PIN" were given. Which of the two was used
is not recorded, and why the face was refused is not proven. `lockScreenWords` holds what each phone reads.

**An iPhone that is not ready says so before any press,** and reads the steps at once: its answer to "can this phone save a key?" is no. The
same day two-factor and the passcode joined the steps. Apple's guide: "To use passkeys, iCloud Keychain and two-factor authentication must
be turned on."

## What refuses a save

The page is only a screen. What stops a colleague's phone is `assertCrmOpen`, asked by the four gates a rep saves through
(`territoryForVisit`, `territoryForRepWrite`, `territoryForValidation`, `territoryForFocusPush`) and by taking a customer off
the Focus list: 423 `crm_locked`. A new way for a rep to save asks it too.

- **A visit is never lost to it.** A save is refused only from a sign-in that did not open Phoenix CRM in the last **24
  hours**, not 3. A visit it stops is kept on the phone as with no signal, and goes by itself within a minute of the opening.
- **With no signal the lock steps aside** (`crm-lock-watch.tsx`): opening needs the server, and a visit does not. The server
  still refuses a sign-in that did not open it that day.
- **The 3 hours are the server's.** Each opening tells the phone how far its own clock is off, so a phone set hours fast is not
  asked for ever.
- The opening is a signed cookie (`crm-lock-cookie.ts`) that names the sign-in it was given to. The same password on another
  phone is another sign-in, so it carries nothing over; and a request that brings one person's cookies beside another's token
  carries nothing over either (`crmOpeningOf`).
- Every question to a phone is used once, within two minutes, by the login it was given to.

## What he sees

- **A phone asks:** a message on Telegram, in Phoenix and on the phone (`crm_lock_asked`), never by email, once a day for one
  phone and for three phones of one person; the rest wait on the page. It names the person, the phone, the hour, whose own
  phone it is when it is a colleague's, and the phone their fingerprint is on when that is another one.
- **Suspicious**, on the list of phones: This is their phone · Not their phone · Let them in without it. The last one can be
  taken back there ("Ask for their fingerprint again").

## Before it is switched on

**A computer is not asked for a fingerprint.** In the 14 days before 26 December, 13 of the 85 reps opened Phoenix CRM on a Windows
computer as well as on their phone, 6 of them on three days or more. His word the same evening: *"I cannot submit visits from
computer. A visit must be submitted from a mobile or tablet."* So on Windows or ChromeOS the list and the plan open and are saved
as before, and a visit or a validation is refused there with words about the device (`assertCrmOpen`, `COMPUTER_VISIT_REFUSED`).
A colleague's phone that calls itself a computer therefore reads the list, as today, and saves neither. A Mac or a Linux computer
is asked like a phone, because that is also what a phone in "Desktop site" calls itself. No visit is logged from a computer whether
the lock is on or off: `.claude/rules/phoenix-crm-visits.md`.

## Switching it on

**His own switch: Phoenix CRM, Settings, "Fingerprint or face", at the top** (owner, 26 December 2026: *"A switch only you see in
Phoenix CRM Settings: off, chosen reps or everyone"*). The Super Admin's alone, on the screen and in the server
(`server/crm-lock-switch.ts`, `assertSettingsWriter`).

- A choice alone changes nothing. The line under it says how many will be asked, and the button is his word.
- "Chosen reps" lists everybody who holds a territory, by name, to tick. It is refused while it would ask nobody.
- It shows what the database holds that moment, never the 30-second copy the rest of the module reads.
- "Off" and "Everyone" keep his ticks, and no choice touches the people he let in: that stays on Suspicious.
- It tells nobody. It starts within 30 seconds, the next time each of them opens Phoenix CRM.

**From the code, on his word:** `.env.local` is production, and the script is dry unless `--apply` is given. The running server follows within 30 seconds.

```bash
node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts
node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode named --people <HR id> --apply
node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode everyone --apply
node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode off --apply
```

An Android phone opened it at the first press on 26 December 2026, and the first iPhone on 27 December. `off` opens it to everybody again at once and forgets nothing.

## What it leaves out

- Reading through the app's own data addresses is not locked, only the pages and the saves. Somebody who writes requests by
  hand with a rep's password could still read that rep's list, as today.
- My Map, the rank, the KPIs, marketing requests, leave and the rest of Phoenix open as they always did.
- Managers.

Pinned by `tests/phoenix-crm-lock.test.ts`, the switch by `tests/phoenix-crm-lock-switch.test.ts`, with the kept visit in `tests/phoenix-crm-visit-outbox.test.ts`.
