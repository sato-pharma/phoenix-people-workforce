# Phoenix CRM opens with a fingerprint or a face

Owner, 26 December 2026, after nine visits of five accounts were saved from other people's phones, every one signed in with
the account's own password. His design, in Arabic: everything stays as it is and the sign-in is the usual one, *but Phoenix
CRM opens with the finger or the face*. By choice: it asks **every 3 hours**, and a phone that cannot do it is let in **by
him, by name**. Then: *"to avoid adding the fingerprint of himself and his friend, only one fingerprint is approved"*.

**It ships switched off** (`phoenix_crm_settings.lock_mode = 'off'`). Switching it on is his own word, a second time after the
release: *"I ask you before each goes live"*.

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

Everybody who holds a rep's territory and is signed in as themselves (`crmLockCovers`). Never a manager, the SFE Manager, the
CEO, the Super Admin, his View as Seat, or a test account. Three modes: `off`, `named` (a few reps first) and `everyone`.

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

It is his own exception to "adding any step to the rep's day needs his word first", and it speaks about the phone, never about
a suspicion.

## Which phone may make the key (`lockStep`)

1. **No key yet:** a phone on the list as theirs, a new joiner's first phone, or a new number that only looks like their own
   phone after its browser was cleared (same make, same model, not an older browser, not a colleague's own phone). Anything
   else waits for him.
2. **A key on file:** it is asked for that one key, and only this phone's own sensor may answer (`transports: ["internal"]`),
   so a phone never offers to borrow the one beside it. An iPhone whose number is not on the list waits for him.
3. **He says "This is their phone"** after the key was made: the next press makes a new key there, and the old one is marked
   `another_phone`. A yes from before the key moves nothing.
4. **He says "Not their phone":** its key is marked `not_their_phone` at once and the phone is refused.

A key is never deleted, only marked. The database holds one live key a person (`phoenix_crm_lock_keys_one_live_idx`).

## What refuses a save

The page is only a screen. What stops a colleague's phone is `assertCrmOpen`, asked by the four gates every save of a rep goes
through (`territoryForVisit`, `territoryForRepWrite`, `territoryForValidation`, `territoryForFocusPush`): 423 `crm_locked`.

- **A visit is never lost to it.** A save is refused only from a sign-in that did not open Phoenix CRM in the last **24
  hours**, not 3. A visit kept on the phone waits (`visit-outbox.ts`) and goes by itself once it is open.
- The opening is a signed cookie (`crm-lock-cookie.ts`) that names the sign-in it was given to. The same password on another
  phone is another sign-in, so it carries nothing over.
- Every question to a phone is used once, within two minutes, by the login it was given to.

## What he sees

- **A phone asks:** a message on Telegram, in Phoenix and on the phone (`crm_lock_asked`), never by email, once a day for one
  phone. It names the person, the phone, the hour, and whose own phone it is when it is a colleague's.
- **Suspicious**, on the list of phones: This is their phone · Not their phone · Let them in without it. The last one can be
  taken back there ("Ask for their fingerprint again").

## Switching it on

`.env.local` is production, and the script is dry unless `--apply` is given. The running server follows within 30 seconds.

```bash
node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts
node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode named --people <HR id> --apply
node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode everyone --apply
node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode off --apply
```

Start with one rep who has an Android phone and one who has an iPhone: the tests answer as a phone does, but no real phone has
opened it yet. `off` opens it to everybody again at once and forgets nothing.

## What it leaves out

- Reading through the app's own data addresses is not locked, only the pages and the saves. Somebody who writes requests by
  hand with a rep's password could still read that rep's list, as today.
- My Map, the rank, the KPIs, marketing requests, leave and the rest of Phoenix open as they always did.
- Managers.

Pinned by `tests/phoenix-crm-lock.test.ts`, with the kept visit in `tests/phoenix-crm-visit-outbox.test.ts`.
