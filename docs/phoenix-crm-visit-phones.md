# Phoenix CRM: the phone behind each visit

Owner, 26 December 2026, about a rep who records visits on a colleague's account: register each rep's phone, and *"if the
visit came from a phone that is not theirs, we get a notification"*. Asked which way to go, he answered *"Build all four.
Alert goes live first, then fingerprint sign-in. I ask you before each goes live"*. This page is the first three: the
registered phones with the alert, two phones at work in the same minutes, and the exact phone model. The fourth, signing in
with a fingerprint on one approved phone, is what stops it; this only tells.

## Why it is needed

On 26 December nine visits of five accounts came from six phones that were not the account's own, and all six had signed in
with the account's own password. A password can be told to a colleague; nothing in Phoenix noticed.

## What is kept

| Where | What |
| --- | --- |
| `phoenix_crm_visit_capture_provenance.session_id` | the sign-in a visit was saved from, read from the signed cookie |
| `….phone_model` | "SM-A155F", when an Android browser answers `Accept-CH: Sec-CH-UA-Model`. An iPhone never does |
| `activity_events.network_address` | the address each page view came from. Only the database compares it |
| `phoenix_crm_account_phones` | each account's phones: `own`, `not_own` or `waiting` |
| `phoenix_crm_other_phone_visits` | one row for each visit from a phone that is not theirs, with the strongest reason it was ever given |

All of it is read by the server from the request, never from the body, except the install id, which only the browser knows.

## What counts as another phone

A phone's name here is the random number its browser keeps (`device-install.ts`). Clearing the browser gives the same phone
a new number, so a new number is not proof. In the 16,882 visits before 26 December there were 195 new numbers; 134 of them
came from two accounts that use a private window, and 65 people had none. So the number is read beside things a cleared
browser cannot change, the strongest first (`judgeVisitPhone`):

| Reason | What says so | Told |
| --- | --- | --- |
| `not_own` | he said the phone is not theirs | every visit after his answer |
| `another_person` | it is another account's own phone | every visit |
| `elsewhere` | another sign-in of the account opened a page within 10 minutes, on another internet line | every visit |
| `another_make` | an Android phone on an account that only has iPhones, or the other way | once a phone a day |
| `another_model` | every phone they own of that make has said its model, and this is none of them | once a phone a day |
| `older_system` | its browser is older than the one every phone of theirs already had | once a phone a day |
| `new_number` | nothing but the number | once |

- **Two internet lines are two phones at work, not two places.** A person who carries two phones, each on its own SIM,
  reads the same. The message says what was seen and no more.
- An address that was not recorded is "not known", never "another line". All 5,940 sign-ins of the month before came over
  IPv4, so two addresses are two lines. If IPv6 ever appears, two phones in one house have two addresses, and
  `phoenix_crm_visit_phone_facts` must compare the first 64 bits.
- An account with five numbers or more in 14 days, none of them used on three days, is never asked about a number. The
  other reasons still speak for it.
- The account's first phone ever is written down as its own, silently.

## When it looks

`watchVisitPhones` runs after the reply to a visit, last of all, because it reads the row just filed. It reads the account's
last 72 hours again: the other phone often opens a page a minute after the visit, and a Thursday's proof is found on
Saturday morning. A reason that grew from quiet to proof is told, even about a visit he was already told of. It swallows
every failure. The read took 46 ms for an account with three phones (production, 26 December 2026).

Test accounts, test entries and the Super Admin's own desk are never looked at.

## What he sees

A message in Phoenix, on Telegram and on the phone, never by email; and two lists on Suspicious, his alone: the phones that
wait for his answer with their latest visits, and the registered phones. "This is their phone" makes it silent. "Not their
phone" sends him every later visit from it. Neither changes a visit, a KPI or a rank, and either can be given again.

## The first list

`scripts/phoenix-crm-register-phones.ts`, run once right before the release. The phone used most in the last 30 days is the
account's own, and so is one that took over from it. A phone used beside it in the last 14 days waits for his answer. On the
real visits of 26 December: 95 accounts, 264 numbers taken for their own, 33 phones of 19 accounts to ask about, among them
all six of that day. Everything is written as already told, so nothing he knows is sent again.
