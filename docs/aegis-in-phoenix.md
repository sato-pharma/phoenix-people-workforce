# AEGIS inside Phoenix

What Phoenix does for AEGIS, Sato Pharma's quality management system, beyond the nightly staff list
(`docs/aegis-staff-feed.md`). AEGIS keeps its own code, database, sign-in and hosting. Phoenix does three
things for it and nothing else:

1. **Shows people the short messages AEGIS prepared for them**, in the bell and on the phone.
2. **Vouches once for a person who wants to choose an AEGIS password**: they are signed in here and typed
   their Phoenix password again.
3. **Shows Human Resources two things of AEGIS** on screens Phoenix already had: what a leaver still holds
   there, and the days of its audits and training.

Nothing of AEGIS is kept here: no record, no document, no report. A message says how many things wait and
by when, never what about. The notice of a leave request may name the audit or training day it falls on. AEGIS decides whom it is open to, team by team; until a System Administrator
there chooses somebody, nobody in Phoenix sees anything of this.

## The messages

The notification drain (`runScheduledNotificationProcessing`, every five minutes) ends its sends with the
step `aegis-messages` (`src/lib/aegis/messages.ts`):

- It asks `GET <AEGIS_URL>/api/phoenix/messages` with `AEGIS_MESSAGES_TOKEN`: 8 seconds, no redirect
  followed, 1 MB at most. AEGIS answers whom it is open to, the messages of the last two days nobody has
  opened (and up to two weeks back, what could not wait and Phoenix never took), its administrators, and
  `lookedAt`, when it last looked at what waits for people.
- `src/lib/aegis/feed.ts` keeps a line only in the exact shape agreed. A text with a link, an e-mail
  address, markup, or any two words with a dot between them (a phone makes a link of those) is refused,
  because it goes to people's phones under Phoenix's name. Lines left out are told to AEGIS's
  administrators once a day, as `aegis.message_unreached`.
- Each message goes by **in-app and push only**, never e-mail, never Telegram. Its key is
  `aegis:message:<number>:<its moment in AEGIS>`, so it is told once. A channel that was claimed and never
  filled in (a restart in the middle of a send) is not told: after five minutes the claim is freed and the
  message is sent again. In that one case a phone may ring twice, which is better than never.
- `aegis.message_urgent` (harm to a patient, a recall, the last day of a report to the Authority) does not
  wait for quiet hours. Everything else does.
- Only somebody with an open Phoenix login is told, and never a test login. Something that cannot wait, for
  somebody without one, is told to AEGIS's administrators at once, by the person's name
  (`aegis.message_unreached`, which does not wait for quiet hours either).
- One person is shown 20 messages of one answer at most: what cannot wait first, then the oldest.

**When AEGIS does not answer** for 15 minutes, its first administrator is told; an hour later the others;
and whoever was told is told when it is back. What is down cannot say so itself. An AEGIS that answers and
has not looked at what waits for people for 15 minutes counts as down, in words of its own; the messages it
did prepare still go. `public.aegis_link` (one
row, service role only) remembers since when, who was told, and whom AEGIS is open to.

## Choosing a password

- The page is `/aegis` (`app/aegis/`). Opened from a message it goes straight on to that message in AEGIS
  for whoever already has a password there; everybody else first chooses one.
- `POST /api/aegis/entry` (`src/lib/aegis/entry.ts`) takes the person's Phoenix password and answers the
  address of AEGIS with a ticket after the `#`: Ed25519, good once within two minutes
  (`src/lib/aegis/ticket.ts`). The ticket signs nobody in. AEGIS holds only the public half of the key.
- **The password, never a passkey.** Whoever holds an open Phoenix session can add a passkey of their own
  to most accounts, so a passkey would prove nothing about who is at the keyboard.
- Refused for a View as Seat, a test account and a developer's preview; five tries in 15 minutes, shared with
  "change my password" (one bucket, so this page is no second set of guesses); a required audit row is
  written before the ticket exists.
- AEGIS decides again when the ticket arrives. Whoever controls documents, approves, or administers AEGIS
  never sets a password this way. AEGIS tells the person and their line manager at once, in both systems.

## What HR sees of AEGIS

`src/lib/aegis/hr.ts` asks `GET <AEGIS_URL>/api/phoenix/hr` with the token of the messages, when somebody
opens a screen that shows it: 4 seconds, no redirect, 1 MB at most. One answer serves a minute from memory,
a failed one 15 seconds. Nothing is stored.

- **A leaver's clearance** (Hiring Documents, Leavers): a line under "Also open" with how many printed copies
  are to be collected and how many open tasks are in their name, and each of them under Details, with the
  copy's place or the task's number and due day. A record is named by its number only. "Nothing held" is said
  only of somebody AEGIS named; somebody it does not know is "Not in AEGIS"; no answer is "Not read". One line
  Phoenix cannot read makes the whole answer unreadable, because leaving it out would clear a person of a
  document they still have. The printed clearance paper is not changed by any of this.
- **The HR Calendar**: audits, inspections and approved training days, on each of their squares, with the
  people each needs. AEGIS gives an audit only once its notice is sent, and never says why it is held. It
  goes 92 days back; an older month says so.
- **A leave request on such a day** tells whoever decides it, in one sentence (`src/lib/vacation/aegis-days.ts`):
  on the request, in the approvals list, in Telegram, and in the notice to the person who can decide now. A sick leave's notice is also an email, so it
  carries none, and the request's page says it. It
  blocks nothing, and is never shown to the person who asked. No answer from AEGIS shows nothing there, and
  the failed read is in the log (`aegis_hr_read_failed`).

## The host

| Variable | Where | What it is |
| --- | --- | --- |
| `AEGIS_URL` | the page server and the worker | The https address of AEGIS. Unset: all of this is off. |
| `AEGIS_MESSAGES_TOKEN` | the worker and the page server | What AEGIS knows Phoenix by. 32 characters or more. AEGIS holds the same value. Unset on the worker: no messages. Unset on the page server: HR's screens say nothing of AEGIS. |
| `AEGIS_ENTRY_PRIVATE_KEY` | the page server | The private half of the Ed25519 key, its 32 bytes in base64url (43 characters). Unset: no password from here. |

To change the key, make a new pair, set the public half in AEGIS (`AEGIS_PHOENIX_KEY`) and the private half
here. A ticket on its way at that moment stops working; the person opens the page again.

## Where it lives

- `src/lib/aegis/`: `config`, `feed`, `link`, `messages`, `ticket`, `entry`, `door`, `hr`
- `src/lib/vacation/aegis-days.ts`, `src/lib/hr-calendar/quality-days.ts`
- `app/aegis/`, `app/api/aegis/entry/route.ts`
- Migration `20261222211500_aegis_link.sql`; the code works before it is applied, and then does less
- Tests: `tests/aegis-in-phoenix.test.ts` and `tests/aegis-for-hr.test.ts`, registered in `tests/run-tests.ts`
- The other half: AEGIS's `src/lib/messages.ts`, `src/lib/phoenix-entry.ts` and `src/lib/for-phoenix.ts`. The shape of the answer and
  of the ticket is a contract: change both sides or neither.
