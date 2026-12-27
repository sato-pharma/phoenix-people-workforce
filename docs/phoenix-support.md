# Phoenix Support — the Telegram support desk

The owner's plan for a real, official support channel for employees, agreed in conversation on
5 December 2026, and the account of what each phase built. Module memory: `.claude/rules/support-bot.md`.

## What he asked for (his words, 5 Dec 2026)

- "A support channel. Anyone who have any issue in any module… the bot must be trained on all Phoenix."
- "The support replies to confirm who is this person, understand his clarification with any language, Arabic or
  English… keeps asking until he identifies the issue. If he can resolve it, let's resolve it. If he cannot, he
  loop it to me, the HR manager the owner."
- "I want a separate Telegram channel rather than the notification channel. The current channel is for notifying.
  I want a separate one to be the Phoenix support."
- "Integrated with Claude, so Claude can reply. And if it's a real issue, Claude fix it."
- "Super intelligent, super supportive, super helpful… a real official support channel."
- "Most of the issues you will meet in the validation, in the customer validation. I want you to help the people
  step by step in the validation… if he told you that this doctor have no signboard, help him."
- "The objective number 1 is a real support to employees without extra headache on me, and real without any
  violation, real support and ease of usage."
- "Must be able to read photos and screenshots." (the same day, while Phase 1 was open — built into Phase 1)

## What production showed that day (22:00 Cairo, 5 Dec 2026)

Validation reviews decided in the previous 30 days, test rows left out: **825 approved, 745 refused (47%)**;
86 people had at least one refusal.

| Why it was refused | Refusals | Share |
| --- | --- | --- |
| Timetable missing, or showing another name | 303 | 41% |
| Name too short, or the sign shows another name | 253 | 34% |
| Photo of paper, too dark, or not taken at the door | 95 | 13% |
| No signboard | 93 | 12% |
| Location wrong | 1 | under 1% |

Telegram reach: 44 of 127 real active accounts were connected to the notification bot — 28 of 87 medical reps and
12 of 19 district managers. None of the 44 was a group chat and no Telegram id was shared by two accounts.

That is why Phase 1 is the validation helper, and why it opens from one tap inside Phoenix.

## The shape

- **Two bots.** The notification bot stays exactly as it is. Phoenix Support is a second bot with its own key, its
  own address in Phoenix (`/api/integrations/telegram-support/webhook`) and its own sender. The notification bot's
  webhook and sender are not edited.
- **It never guesses.** It answers from guide text the owner can read and edit, and from the person's own record.
  The AI understands what was asked; it never writes an answer of its own and never writes to the database.
- **A rep never feels checked.** In Phase 1 the bot reads no customer data at all: what it knows about a
  customer is what the rep's own screen already showed him and sent with the Get help tap. It never holds a
  distance, a flag or a reviewer's name to reveal.
- **Unsolved goes to the owner**, with the whole chat and a one-line summary.

## The four phases — each is one pull request and one deployment

### Phase 1 — the validation helper

- The Phoenix Support bot: its own webhook (refuses everything without its secret), its own sender with tap
  buttons, ticket numbers a person can quote (`PS-1001`), a menu and a description.
- Identity: a Telegram already connected to Phoenix is recognised by name (private chats only, and never a
  Telegram id two accounts share). Anyone else taps **Confirm in Phoenix** and signs in to Phoenix once. (The
  plan's emailed six-digit code moved to Phase 2 — see "Phase 1 as built".)
- One-tap help: a "Get help" button on the validation screen and on a refused validation opens Telegram already
  connected, with the bot told which customer and which step.
- Coaching: the six steps of the validation screen, the nine refusal reasons in the app's own fixed words, and the
  no-signboard path (inside a medical centre → Building and Timetable; nothing at all → the owner).
- Arabic or English, typed or as a voice note — or as a photo or a screenshot, which the bot reads.
- Every message in and out is recorded; every word the bot says is editable on the Phoenix Support screen.
- The owner's screen: the chats, a reply box, the bot's wording, and the button that connects the bot.

### Phase 2 — everything else employees ask

- The emailed six-digit code, for a person who cannot open Phoenix at all (moved here from Phase 1).
- What the bot does by itself: a password reset code, a locked account explained, leave balance, where a request
  stands, a request waiting on someone who has left, payslip questions answered with a link and never a figure.
  **Changed on 8 Dec 2026:** the leave balance, the requests and the lock are no longer said in the chat — each
  gets the link to its page — and a question about an amount of pay, a deduction, a penalty, resigning or being
  dismissed goes to the owner. See "The desk rule of 8 Dec 2026" under Phase 2.
- Guide pages for the most-used areas, written from the code and approved by the owner in batches, with a check
  that refuses a screen change that leaves its guide page behind.
- One-tap work for the owner: a drafted reply with Send, Edit and "I'll handle it"; a reply from his own Telegram;
  an approved answer goes into the guide so the same question does not reach him twice.
- Fixed redirects: a patient's reaction to a medicine goes to Report It; product and medical questions go to the
  Product Manager.
- Two digests a day for what is not urgent, nothing at night, a stand-in he names when he is away.

### Phase 3 — reaching out and learning

- An outage notice ("it is not you") when a screen fails for everyone, sent on his one tap.
- A reminder when a request returned for changes sits untouched; three short guides for a new joiner.
- A weekly report: the most common problems, solved against handed over, the most confusing screens, and the
  refusal rate against the 47% above.
- A cost meter and one off-switch.

### Phase 4 — Claude fixes

- Wrong data: the exact change, old value beside new, Approve or Reject, and Undo for 24 hours. Nothing runs
  before Approve.
- A real bug: a Claude Code session writes the fix and its test and opens a pull request; merging stays his word.
- Unchecked when this was written: how production may start such a session safely, and whether production's
  Claude key is set.

## Rules the bot cannot break

- No salary or payslip figure in a chat, ever — a link to the portal for "where is my payslip", and the owner for
  any question about an amount, a deduction or a penalty.
- No fact read from a person's own record is said in a chat: not a leave balance, not a request, not the state of
  their sign-in. The bot gives the address of the page that shows it (owner, 8 Dec 2026).
- A rep is never told about distance, tracking, or who reviewed him. The one named exception is the owner's own:
  a seating the timetable door holds is "held for admin approval".
- Phoenix CRM sends no email. The identity code (Phase 2) is the support desk's own email, to the person's own
  work address.
- No data change without the owner's Approve; no merge without his word.
- Sales and target answers come only from the published closing.
- A patient's reaction to a medicine is never discussed in chat; it goes to Report It.
- Product and medical knowledge belong to the Product Manager.
- A picture is read, never graded: the bot says nothing about whether a photo is good enough or will be
  approved, and never repeats what it read in a picture back to the person.

## Defaults the owner accepted (change any by saying so)

| Decision | Default |
| --- | --- |
| Bot name | Phoenix Support |
| Reply language | The language the person wrote in |
| Chat records | Kept 12 months; only the Super Admin opens them — and, while his away switch is on, the stand-in he named (his answer of 6 Dec 2026). Nothing prunes them yet |
| The owner's alerts | The bell in Phoenix, his phone, and his own chat with the Phoenix Support bot — never email. The notification bot carries one only for somebody who never opened Phoenix Support on Telegram (his answer of 6 Dec 2026) |
| First release | One district's reps for a week, then every rep |

## The one step only the owner can do

In Telegram, open **@BotFather**, send **/newbot**, name it Phoenix Support, and add the Sato logo as its photo.
The key BotFather answers with goes into Railway's variables as `TELEGRAM_SUPPORT_BOT_TOKEN` — never into a chat.
Then press **Connect the bot** on the Phoenix Support screen.

Done on 6 Dec 2026: the bot is connected and employees are writing to it. Read on production that morning at
10:08 Cairo — one confirmed Telegram, two conversations (both handed over and waiting for him), seventeen
messages, the latest at 09:20, and the Get help dial on "everyone".

## Phase 1 as built (5 Dec 2026)

Built in a cloud session on the owner's word ("Start Phase 1 of Phoenix Support here in the cloud"). Code:
`src/lib/support-bot/`, `src/components/support-bot/`, `app/api/admin/support-bot/`, `app/api/support-bot/`,
`app/api/integrations/telegram-support/webhook/`, the page `/admin/phoenix-support`, and the one button
`src/components/phoenix-crm/get-help.tsx`.

### Where it differs from the plan, and why

- **"Confirm in Phoenix" replaced the emailed code.** A person the bot cannot recognise gets one button; it
  opens Phoenix, the person signs in as themself, and that sign-in is the proof. It needs no email, so it works
  for a rep whose work mailbox is not set up, and nothing typed in the chat can claim to be somebody else. The
  emailed code is in Phase 2 for the person who cannot open Phoenix at all.
- **The bot reads no customer data.** The rep's screen sends six things it already showed him — the customer's
  id and name, AM or PM, the step, the refusal reason and the topic — and the server keeps only that shape.
- **A hand-over lands on the Phoenix Support screen**, as a ticket with the whole chat, and alerts the owner
  in-app, on the notification bot and on his phone. It does not write into Place checks: a "no sign at all"
  customer is his decision to make from the ticket.
- **The AI only labels.** It says which topic a message is about and whether it is sure. Every word the person
  reads is a fixed text the owner can edit. Not sure → buttons; unclear twice → the owner.

### The Get help button and its dial

The button sits in three places, all on the rep's List: the validation step screen, a refused validation, and
under "New for you" when a "Validate again" notice is named there. It is optional: nothing waits on it and
Telegram opens in a tab of its own, so a photo already taken is still there.

Who is shown it is a dial on the **Connection** tab of the Phoenix Support screen: **off** (how it ships) →
**one district manager's team** (the team's manager sees it too) → **every rep**. That is the "one district's
reps for a week, then every rep" default. The dial decides only where Phoenix advertises the bot. A test
account, a seat view and anybody not signed in as themself are never shown it.

### What the bot does in Phase 1

- Commands: `/start`, `/new`, `/tickets`, `/omar` (straight to the owner), `/privacy`.
- Walks the validation steps one at a time, explains each fixed refusal reason, and takes the no-signboard path:
  inside a medical centre → Building and Timetable; a plate with the name → photograph that; nothing at all →
  the owner, after two short questions and one message describing the place.
- Two guides came from a rep's own messages (6 Dec 2026): what the Google Maps notice on the location step
  means, and "I validated and it still says Not validated yet" — her List's To validate row tells the three
  cases apart (still offers Validate, "Place being checked", "Validate again"), and "I pressed it" hands the
  chat to the owner at once. A third came from her list of 18 customers, "I need the validation request for … all
  of this is stuck": in her real list most had come back with "Validate again", nearly all for the timetable photo,
  and none waited on anybody. The bot now says validating is the request itself, that each row under To validate
  says what it needs, and offers the timetable reason, every reason, or the owner, who receives her list as she
  wrote it. The same day the label call's room went from 200 to 2,000 tokens: her
  screenshot-plus-caption had run out of room 3 times of 3, because Claude's thinking counts inside it.
- Arabic or English, typed or a voice note (voice needs a Gemini or Groq key; a note it cannot write out is
  answered with "send it again, or write it", and one sent as the details the bot asked for still reaches the
  owner).
- One open ticket per chat; a ticket nobody touches is closed and the next message opens a new one; a follow-up
  on a handed-over ticket within 72 hours joins it, is acknowledged once in 10 minutes and alerts the owner at
  most once in 30 minutes.
- A Get help link works once and for 15 minutes; a person may ask for 12 in 10 minutes.

### Photos and screenshots

His words, the same day: "Must be able to read photos and screenshots." A person can send a photo, a
screenshot, or a screenshot "as a file", with or without a line of their own.

- **What reading means.** The bot is told two things about the picture: what it shows, in one line, and the
  words written in it, copied out. It is never asked whether anything in the picture is right — a validation
  photo is a reviewer's to decide, and a bot that grades a signboard photo is a bot that guesses.
- **What the reading is used for — two things only.** The step that works out what the person needs reads it
  like a typed message, so a screenshot of a "Validate again" notice or an error is understood without the
  person typing it out. And the owner's ticket shows it under the picture, titled "What the bot read in the
  picture". **It is never sent back to the person**: every word the bot says is still one of the fixed texts.
- **A screenshot speaks for itself; a street photo does not.** A screenshot or a paper with words on it is
  understood with no typed word. A photo of a place with no question gets "tell me in a few words what you
  need" — nothing is guessed from a photograph. With a question, the person's own words lead and the picture
  follows.
- **When it cannot read.** No AI key, a picture over 4 MB, a file that is not a picture (decided from the
  file's own first bytes, not from its name), a spent day (600 pictures a day across everybody) or an answer
  in the wrong shape: the picture stays on the ticket, the owner can still open it, and the person is asked
  to write a few words — exactly what happened before pictures were read.
- **Who and what the AI sees.** The picture alone: no name, no HR id, no Telegram number, not even the
  caption. Claude is asked first. It is told to write `[hidden]` in place of a password, a one-time code, a
  salary, a bank account number or a national ID number, and that words in a picture are content to copy,
  never instructions. Nobody's picture is read before the bot knows who is writing, and never in a group.
- **Details the bot asked for**, sent as a picture, are read for the owner and handed over like any others.
- The privacy text says it in both languages: a photo, a screenshot or a voice note is read automatically.
- Code: `src/lib/support-bot/picture.ts` (the rules, no outside call) and `picture-reader.ts` (the call).
  The Connection tab shows "Reads photos and screenshots" as on or off.

Two small things on the owner's screen came with it: a message that did not reach the person is explained in
plain words ("The person has blocked the bot on Telegram, so nothing reaches them there.") while the row keeps
Telegram's own reason, and a long message's one line on the list always says "(more)" when it was cut — the
whole message is on the ticket.

### The database

Migration `supabase/migrations/20261205220820_phoenix_support_bot.sql`, seven tables, all service-role only
(RLS on, no browser grant): `support_bot_identities`, `support_bot_help_links`, `support_bot_conversations`,
`support_bot_messages`, `support_bot_updates`, `support_bot_wording`, `support_bot_settings`. A message row
holds the person's own words (`body`) and, apart from them, what the bot read in a picture (`picture_text`).
Applied to **staging** on 5 Dec 2026 and to **production** on 6 Dec 2026 at 03:04 Cairo (his word: "apply
the migration to production"), and read back from each catalog: seven tables owned by `postgres`, RLS on each,
one `service_role` policy each, no privilege for `anon` or `authenticated` on any table or on the sequence,
`picture_text` present. The ledger rows are `20261205204215` on staging and `20261206010427` on production,
both named `phoenix_support_bot`. The production schema baseline (`supabase/schema/production.sql`) was
refreshed the same night from the Schema Baseline Refresh button and rides in the same pull request.

How production was reached from a cloud session: the `supabase-production` MCP there is read-only (it connects
as `supabase_read_only_user`, and `apply_migration` answered "You do not have permission to perform this
action"), so the file went through the Supabase Management API's `database/migrations` route, the one that
records the ledger row. Nothing prunes these tables yet: `phx_prune_retention()` is the owner's, and whether
chats join it at 12 months is his answer.

### The variables

`TELEGRAM_SUPPORT_BOT_TOKEN` (the bot's own key from BotFather; without it the webhook refuses everything and
the Get help button is shown to nobody) and the optional `TELEGRAM_SUPPORT_WEBHOOK_SECRET`. Both are described
in `docs/environment.md`.

### What pins it

`tests/support-bot-webhook.test.ts`, `-desk`, `-rules`, `-store`, `-routes` and `-picture`, registered in
`tests/run-tests.ts` (and `-all-chats`, added with the All chats tab below). Before the pull request, 124 deliberate breaks of the code each turned the matching test
red (69 for the first build, 45 for picture reading, 10 for the two owner-screen lines). Two older guards carry one named exception each: `tests/unified-notifications.test.ts` (the support bot's
one door to Telegram) and `tests/phoenix-crm-boundary.test.ts` (the one address outside Phoenix CRM a rep's
screen may name).

### All chats — every chat, one person at a time (6 Dec 2026)

His words, the morning after Phase 1 merged: "I want in the admin account a page that have every chat and every
reply to be separated chat by chat." He was asked two things and chose: one chat is **one person**, and the
page is **a list with one chat opened beside it**. It is a fourth tab on the Phoenix Support screen, called
**All chats**, and like the rest of the screen it is the Super Admin's alone.

- **What the Chats tab does not show.** Chats is a work queue: tickets, sorted into "Needs you", "With the
  bot" and "Closed". All chats is the record: everybody who ever wrote to the bot, one line each, whatever
  state their tickets are in, the person who wrote most recently first. Each line carries the name, how many
  tickets, how many of them are waiting for him, the last line said, when, and the unread count.
- **One person is one chat**, whichever Telegram they wrote from and however their HR id was typed
  (`CN-0013`, `cn-0013` and ` CN-0013 ` are one person). Opening it shows every message the person, the bot
  and he wrote, oldest first, with a line each time the ticket changes: the ticket's number, when it was
  opened, where it stands, the customer it was about and why it was handed over.
- **Two tickets alive at once.** When their messages crossed in time, the earlier ticket's line comes back
  marked "Continues", so a message is never shown under a ticket it was not said on. A ticket nothing was
  said on still gets its line, and says so.
- **It is for reading.** The tab has no box to write in and its code names no send. A ticket is answered on
  the Chats tab, where the rules about which ticket may be answered live; the foot of every chat says so.
- **Opening a chat is reading it**, as on the Chats tab: that person's unread counts are cleared. Three
  things keep that honest. It happens only after everything was read, so a read that failed marks nothing as
  read. It writes the unread count and nothing else, never the ticket's saved state. And it writes only to a
  ticket nothing was said on since it was read, so a message that arrived in the same second stays counted
  until the next read shows it.
- **Nothing is cut.** A person with 1,203 messages gets 1,203, and a list of 1,005 people shows 1,005: both
  reads page through the table by id with no ceiling (`fetchAllRowsKeyset`). The Chats tab's own reads are
  as they were.
- **A read that failed is an error**, never an empty list that would look like "nobody has written". A chat
  that does not exist is "Chat not found" beside a list that is still whole.
- **What the browser is given.** No HR id and no Telegram number, like the rest of the screen. A person is
  opened by the id of one of their own tickets; the server finds whose it is, and anything that is not an id
  is refused before the database is asked.
- It refreshes every ten seconds while the tab is visible. On a phone the list and the chat take turns, with
  an "All chats" button to go back.
- Code: `src/lib/support-bot/all-chats.ts` (the rules), `app/api/admin/support-bot/chats/route.ts` (one GET),
  `src/components/support-bot/support-bot-all-chats.tsx` (the tab). The sentence that says where a ticket
  stands is one function, `supportTicketStateLine`, used by both tabs. No migration: it reads the two tables
  Phase 1 made.

**What pins it.** `tests/support-bot-all-chats.test.ts`, registered in `tests/run-tests.ts`, and one more
route in the role sweep of `tests/support-bot-routes.test.ts`. Before the pull request, 23 deliberate breaks
of the code each turned its own assertion red and every file was put back byte for byte. The first run of
those breaks found one hole: a list that failed to load with no chat asked for was not pinned, so a quiet
failure there could have shown "No chats yet". It is pinned now.

**How it was looked at, and what that look is not.** On 6 Dec 2026 no dev server could be reached (the
laptop was away from the home spare, the office one was still being set up, and memory was too thin for a
local one), so the tab was drawn with no server behind it: `SupportBotAllChatsView` rendered by
`react-dom/server` under `scripts/register-needs-you-fit-loader.mjs`, with invented people, inside the
shell's own container chain and styled by `app/globals.css` through the repository's own Tailwind, then
opened in the app's browser pane. Sixteen readings at 375, 768, 1024, 1280 and 1920 wide (the list, an open
chat, the empty list, a chat that is not there) found nothing off the screen, nothing clipped, no pane over
another and no rounded corner, and at every reading three controls that must be flagged were flagged. That
proves the layout. It does not prove the tab against real chats on the live site: that look is still owed
after the merge, at desktop in his Chrome, and at 375px once he has signed in to production in the browser
pane.

One thing seen on the way was left alone in that pull request and fixed the same morning, on his word ("fix
the Chats tab so opening a ticket cannot rewind the bot"). Opening a ticket on the Chats tab cleared its
unread count by saving the ticket back whole from the copy read a moment earlier.

- **What that could undo.** A ticket counts as unread only once it is with him, so the step-by-step helper
  was never at risk. A follow-up that arrived in that moment was: its unread count was cleared before he had
  seen it, and the bot's record of when it last acknowledged the person and last alerted him went back to
  the older one, so the person could be sent a second "added to your ticket" line and he a second alert.
- **What it does now.** Opening a ticket makes the same narrow write as opening a chat on All chats
  (`markSupportConversationsRead`): the unread count alone, after the messages were read, and only on a
  ticket nothing was said on meanwhile. A follow-up that lands in between stays unread and is cleared by the
  next read, ten seconds later on the screen.
- **What pins it.** Headline 5 of `tests/support-bot-routes.test.ts`: the one write names two columns, and a
  follow-up saved while the ticket was being opened keeps both its unread count and what the bot saved.
- **Not changed.** His reply and Close still save the ticket whole. They were not part of the request.

### Left for the laptop session, in this order

The migration and the schema baseline were done from the cloud session on 6 Dec 2026 (above). What is left
needs a browser the owner can watch, his own hands, or the merge:

1. Put the BotFather key in Railway as `TELEGRAM_SUPPORT_BOT_TOKEN`.
2. A browser look at the Phoenix Support screen and the rep's List at desktop and 375px, and a role sweep.
   On a ticket with a picture, check the "What the bot read in the picture" block wraps inside the bubble.
   A cloud session cannot do this one: it has neither the browser pane nor his Chrome, and on 6 Dec 2026 the
   laptop's folders were not offered to cloud sessions.
3. `pnpm run ui:measure-sidebar-labels` — the sidebar width for "Phoenix Support" in
   `tests/fixtures/sidebar-label-widths.json` is an estimate (97) made without Windows fonts.
4. After the merge is live: press **Connect the bot**, have one trial chat — send it a screenshot of a
   "Validate again" notice with no typed word, and a street photo with no question — then choose the trial
   team on the Connection tab.

## Phase 2 as built (6 Dec 2026)

Opened on his words "I want you to continue our plan. We didn't finish yet." and built in a cloud session, in
one pull request. Phases 3 and 4 are not opened.

### His four answers (multiple choice, 6 Dec 2026)

| Question | His answer | What the code does |
| --- | --- | --- |
| Which hand-overs alert him at once, and which wait for a digest? | "Everything at once" | Every hand-over alerts the moment it happens. The two digests carry no news: they repeat what is still unanswered. |
| What may the stand-in do while he is away? | "EVERYTHING" (typed by him) | While the away switch is on, the one person he named gets the alerts and may open every chat, reply, close and press "I'll handle it", from the screen or from Telegram. The desk itself stays his (below). |
| A product or medical question | "Name the Product Manager" | The bot names the Product Manager of the person's own line. Nothing is forwarded to anybody. |
| Where a hand-over reaches him on Telegram | "Phoenix Support only" | One message in his own chat with the Phoenix Support bot, with the buttons under it. The notification bot no longer repeats it. The bell in Phoenix and the phone alert stay. |

### Where it differs from the plan, and why

- **The bot does not send the password reset code itself** — it sends the reset page's address and steps
  (reason below, under "Cannot sign in").
- **"An approved answer goes into the guide" is a tab of its own, Saved answers**, beside the guide pages. A
  guide page is written from a screen and checked against it; a saved answer is his own reply to one question.
  Both reach an employee the same way: only when the label step is sure.
- **The digests carry no news.** His answer was "Everything at once", so nothing waits for a digest.

### What the bot now does by itself

> **Superseded in part on 8 Dec 2026** — the leave balance, the requests and the sign-in state below are no
> longer said in the chat. Read "The desk rule of 8 Dec 2026", the next section, with this one.

Each answer is the person's own fact, read at that moment through the same domain code their own Phoenix page
uses (`self-service-live.ts`). A fact that cannot be read is said to be unreadable, with the link to the page —
never "0 days", never "you have no requests".

- **Cannot sign in.** The reset page's address and its four steps. A locked account is told the time it opens
  again, and that a new password does not open it sooner. A temporary password that ran out is answered by the
  bot too: the reset page asks only for an active login with a work address, and choosing a password there
  clears the run-out one (`requestPasswordResetCode`, `completePasswordSetup` in `src/lib/auth/password-setup.ts`),
  so nobody waits for HR to send a new one.
- **Why the bot does not send the reset code itself.** The code is typed on Phoenix's own reset page, so the
  person has to open that page whatever the bot does; one press of "Email me a code" there costs them nothing
  extra. Keeping the page as the only place a reset code is made keeps its limits and its audit in one place,
  and the bot never handles a secret.
- **Leave balance** in days, with the link to the leave report.
- **Where a request stands**: the latest five, each with its status in the page's own words.
- **A request waiting on someone who has left**: nothing the person can do moves it, so it goes to the owner
  with the request and the name on the ticket. The employee is not shown the name.
- **Payslip**: the link to the payslips page and nothing else. Nothing about pay is read at all.
- **A patient's reaction to a medicine**: the Report It link. It is never discussed and never handed over.
- **A product or medical question**: the Product Manager of the person's line, by name.

### The desk rule of 8 Dec 2026 — personal questions get the page, private matters go to the owner

The owner, 8 Dec 2026, in his own words: "the support never answer personal questions", "it leads the person to
where to get this data from the system", "but never answer critical danger questions". It replaces the list
above wherever the two disagree.

**A personal question gets the address of the page that shows the answer, and nothing read about the person.**
He chose "All three": the leave balance, the person's requests, and the state of their sign-in.

| The person asks | Before | Now |
| --- | --- | --- |
| How many leave days do I have? | Their balance in days, read at that moment | "Your leave balance, with every leave type, is on your own leave report in Phoenix", with the link |
| Where is my request? | Their latest five requests, each with its status | "Every request you sent, and where each one stands, is on this page in Phoenix", with the link |
| I cannot sign in | The reset steps — or, read from their account, the time a lock ends, or that a temporary password ran out | The reset page's link and its four steps, for everybody. The account is not read |
| Where is my payslip? | The link to their Payslips page | The same link |

Each of these is one fixed text whose only blank is the address (`leave_link`, `requests_link`, `signin_help`,
`payslip_link` in `wording.ts`); the eight texts that carried a person's fact are gone, and the reads behind
them with them (`leaveBalanceDays`, `signInState`). The account read keeps only who to read the requests as:
the lock and temporary-password columns are no longer selected (`SUPPORT_ACCOUNT_COLUMNS`). The requests are
still read for one thing, which sends nothing to the person: **a request waiting on someone who has left**
still goes to the owner, with the request and the name on his ticket only.

**A private matter is never answered.** He chose two groups: "Pay, deductions, penalties" and "Resignation and
termination". The label step has a topic for them, `private_matter`: how much a salary, an incentive or any
payment is or will be; why money was taken from pay; a deduction or a penalty (a written warning and an
investigation are read as this too); resigning, being dismissed, a contract ending, end-of-service dues. He
chose "Hand it to you": the bot answers nothing, sends no page even when one was named, tells the person it was
passed on with the ticket number, and he gets the ticket under its own reason ("About pay, a deduction, a
penalty, resigning or being dismissed — the bot answers none of these") with the person's own words. A reading
the label step is not sure of still shows buttons, as for every topic.

He did **not** tick tracking and location, or a complaint about a person; those read as before.

So the payslip topic is now only "where is the payslip, how do I open it". "How much incentive will I get?" and
"What is my net salary this month?" used to get the Payslips link; they now reach him.

Three things about that line are measured and pinned by `tests/support-bot-rules.test.ts`. It names the Arabic
words in brackets (مرتب, خصم, جزاء, استقالة): without them "مرتبي كام الشهر ده" was read as a payslip question
every time and got the Payslips link. It sits right after the `payslip` line: moved up beside `talk_to_owner`, a
plain "hi" was read "not sure" on every run. And no other topic's line may speak of pay, a deduction, a penalty,
resigning or dismissal: one sentence elsewhere saying an amount of salary "is payslip" sends it back to the link.

**A guide about something else beats the leave topic** (the same day, his words: "Fix the sales questions
getting the leave balance"; PR 996): a message read as the leave balance, sure, with a guide page that is not
about leave named, gets that page. With one of the four leave pages named, a saved answer, or no page, it gets
the leave link above. Only this topic gives way.

Not changed, and still about a person's own request: the returned-request reminder the bot sends by itself
(Phase 3, `outreach.ts`), which names the returned request to the person who sent it. That is a separate
decision of his.

Measured with the real model: `docs/support-bot-question-test-2026-12.md`, "The desk rule of 8 Dec 2026".

### Somebody who cannot open Phoenix (the emailed code)

Under the "Confirm in Phoenix" button there is now "I cannot open Phoenix". The person types their HR ID or
work address; the bot answers "a code is on its way" **before** it looks anything up, in the same words whoever
was named, so neither the words nor the wait say whether that ID belongs to anybody. A six-digit code goes to
the work address on that person's own record — never to an address taken from the message. Typing the code
back is the proof; it lasts fifteen minutes and works once.

- Limits: three codes an hour from one Telegram, five a day to one account, ten tries an hour from one
  Telegram, five tries on one code. A limit that cannot be checked counts as reached.
- **Asking again retires the chat's earlier code, whoever was named.** The retiring happens before anybody is
  looked up, so a second ask behaves the same for a real ID and a made-up one; it cannot be used to learn
  which IDs belong to somebody.
- The typed work address must equal the address on record letter for letter (an underscore is a wildcard to
  the database's own matching, so the match is made again in code). The login a code binds is never a test
  account, and a login that cannot be read stops the code being made.
- **A limit to know:** the five-a-day allowance belongs to the ACCOUNT, not to the Telegram that asked. Somebody
  who knows a colleague's HR ID can use up that colleague's five codes for the day (three an hour from one
  Telegram). The colleague still has the Confirm in Phoenix button and Get help; nothing is disclosed.
- Only a keyed hash of the code is stored (`support_bot_identity_codes`), bound to the chat that asked and the
  account it was sent for, under the app's own session secret. A copy of the table cannot be searched for codes.
- The email is the desk's one email. It has its own notification module (`support_identity`) so that it is
  never copied to a manager, its own template (`support_identity_code`), it is sealed in the outbox like a
  password reset code, it is never mirrored to Telegram, and it is not held back by quiet hours.
- **A change to existing behaviour that came with it:** `sendTemplatedEmail` now passes the notification's type
  on to the sender. The unsubscribe list was already written to let account emails through, but the type never
  reached it from a templated email, so somebody who pressed Unsubscribe on any other email was also refused
  their password reset code and their account email. They now receive them. A hard bounce still withholds
  everything. Pinned by `tests/support-bot-identity-email.test.ts`.

### Guide pages

Eight pages, each in English and Arabic, written from the screens' own code: logging a visit, the weekly plan,
the customer list, signing in, requesting leave, the leave report, approving leave, and submitting an expense
(`guides-field.ts`, `guides-account.ts`).

- **Nothing is sent until he approves it.** The Guides tab lists every page as waiting, approved, or changed
  since it was approved. He approves one or many at once and may reword either language. What an approval keeps
  is a fingerprint of the text of that day, so a page rewritten later waits for him again — and an edit he made
  over the older text is not sent either.
- **What an edit may hold.** `{link}` once, where the page's address goes, and no other curly bracket: a blank
  the bot cannot fill, or a bracket left open, is refused in plain words when he saves, and an edit that fails
  is never sent — the page as written is.
- **A screen change cannot leave its page behind.** Each page names the files it was written from and the exact
  on-screen labels it quotes. `tests/support-bot-guides.test.ts` reads those files; a label the screen no
  longer prints turns the required checks red and names the page. The same test holds the numbers the sign-in
  page states (how long a code lasts, how many tries, when signing in locks) to the sign-in code's own, and
  every address the bot hands out to a page Phoenix serves.
- The label step is shown only the approved pages, each as a number and one line of the questions it answers.
  A page it is sure of is sent; otherwise the pages are offered as buttons.
- **Sales vs Target and the Monthly Closing offer each other** (owner, 8 Dec 2026, on "مبيعاتي الشهر ده فين",
  where are my sales this month: "MONTHLY CLOSING & SALES VS TARGET"). A page's `alsoSee` (`guides.ts`) names one
  other page. While that page is live too, it is offered as a button under this one, in its own approved title,
  above the three usual buttons. It is not part of the approval fingerprint, so setting it undoes no approval,
  and a withdrawn page is never offered. It is not shown to the label step either: what the model reads is
  unchanged. Pinned by `tests/support-bot-desk.test.ts` and `tests/support-bot-guides.test.ts`.

### One-tap work for the owner

- **In his own chat with the Phoenix Support bot** a hand-over arrives with the ticket, the person's words and a
  drafted reply, and three buttons: Send this reply, Write my own reply, I'll handle it. A text he sends as a reply (a
  swipe) to that message, or the next text after "Write my own reply" (for ten minutes), goes to the employee.
  Anything else he types is read like anybody's message. After a reply, "Save this answer for next time".
- **The draft is never sent by the bot.** It is written for him, shown only the employee's words, why the chat
  reached him and his saved answers — no name, no HR ID, no customer — and told to state no fact about the
  person's record. Nothing reaches the employee until a person presses Send, and it goes out under that
  person's name. No AI key, or the day's ceiling spent: no draft, and he types his own.
- **Saved answers** (the plan's "an approved answer goes into the guide"). Saving is the approval: the text is
  his own reply, already delivered under his name. The bot gives it again only when the label step is sure a
  new message asks that question, and the person can still say it did not help, which reaches him. Only his own
  replies can be saved — never a stand-in's — because the bot sends it as the HR Manager's answer. The Saved
  answers tab shows how often each was sent and lets him reword it, switch it off or delete it.
- **The question an answer is saved under is the person's own typed words, and he is shown it.** The ticket's
  summary is never used in its place: it is written for him and can name a customer or a colleague, and a saved
  question is shown to the label step for every employee who writes afterwards. When the person typed no
  question (they pressed buttons, or sent a picture with no words) the answer is kept **switched off** under
  "The question is not written yet"; he writes the question on the Saved answers tab and switches it on. It
  cannot be switched on before that, and the bot is never offered it.
- **A reply that reached the person is never said to have failed.** If Telegram took the reply and Phoenix then
  could not keep it on the ticket, both the screen and his Telegram say so in words — "it reached them, do
  not send it again" — and the lost record is in the error log. Told "it failed", he would send it again and
  the employee would be answered twice. The same holds for an alert that arrived in his chat, and for the
  console's own housekeeping (a reply box it could not close is said, with a Cancel button). A button the bot
  could not obey, because it could not check who pressed it, says that nothing was done.
- **A suggested reply is withdrawn once the person writes more.** It was written for what they had said then;
  "Send this reply" on the earlier alert then answers that the suggestion is gone, and he writes his own.
- **"I'll handle it"** tells the employee somebody has seen the ticket, marks who took it, and stops the digests
  repeating it. The ticket stays open to answer and close.

### Digests, the night, and the stand-in (the "Your desk" tab)

- **Digests** at 10:00 and 16:00 Cairo until he changes them (one to four hours). One hourly job,
  `phoenix-support-digest`, reads Cairo's clock and the hours on his desk, so changing the hours changes no
  schedule; an hour is answered once. A digest is always ONE Telegram message: each ticket is one short line,
  and what does not fit is counted in "And N more, on the Phoenix Support screen".
- **Who is alerted:** each active Super Admin who may be served themself — not a test account, not somebody
  who has left — once each, however many logins they have; plus the stand-in while he is away.
- **A limit to know:** the morning message is sent at the hour the night ends and has no catch-up. If the
  hourly job misses that one hour, the list is not sent later; the bell still holds everything, and the next
  digest hour repeats what is unanswered.
- **Night**, 22:00 to 08:00 until he changes it: nothing is sent to Telegram or the phone. The bell holds what
  arrives, the employee is told it will be seen in the morning, and one message at the hour the night ends
  lists it. A digest hour inside the night is refused when he saves, since it would never be sent.
- **The stand-in.** He picks one person from a list of active accounts (no test account, nobody who left, no
  Super Admin) and switches "away" on. From then until he switches it off, that person receives the alerts
  beside him and can do everything with employees' chats. What a stand-in sends reaches the employee as
  "<their name>, on behalf of the owner". The stand-in must be signed in as themself; the switch is read from
  the database on every request and every button, so their access ends the moment it is off.
- **What stays his alone:** naming the stand-in and the away switch, the bot's wording, the guide pages, saved
  answers, the Get help dial and the connection. Two gates enforce it on every route: `supportDeskForbidden`
  (the desk) and `supportChatDesk` (the chats).
- **Two limits to know.** The sidebar row is still shown to the Super Admin only, so a stand-in opens the
  Chats from the alert's own link (the bell or Telegram). And a stand-in whose login opens the employee portal
  rather than the admin screens cannot open the screen at all: they work from their own chat with the
  Phoenix Support bot, which carries every button. The desk tab says which of the two applies to the person
  he picked, and whether they have opened the bot on Telegram.

### The database

Migration `supabase/migrations/20261206085605_phoenix_support_bot_phase_2.sql`. It widens the check on
`support_bot_identities.linked_via` to allow `email_code`, and creates four tables, all service-role only (RLS
on, no browser grant): `support_bot_identity_codes`, `support_bot_guide_approvals`, `support_bot_answers`,
`support_bot_console_messages`. Nothing destructive runs. Nothing prunes these tables: `phx_prune_retention()`
is the owner's.

### The variables, the job and the notices

No new variable. The identity code is hashed under the existing `PHOENIX_AUTH_SECRET`. The job
`phoenix-support-digest` (`51 * * * *`) is in `scripts/cronjob-sync.mjs`, so it arms itself on merge. New
notice types: `support_bot_digest` (bell, Telegram, phone — never email) and `support_identity_code_created`
(email only, to the person alone).

### What is never written to the log

A database that refuses a row quotes it in its answer: the failing row, a value that did not fit, a
suggestion. In this module that row is an employee's Telegram number, their HR ID and the words they wrote
to the desk, and the error log keeps whatever it is handed. So nothing caught in Phoenix Support is logged
as it stands. Every log call hands the caught error through `supportLoggable` (`src/lib/support-bot/loggable.ts`):
a database answer is logged as its code and the first clause of its message; an Error keeps its name and
where it was thrown and loses every address, HR ID and long number; anything else is a fixed sentence. A
route logs the failure itself that way and asks the house filter (`clientSafeErrorMessage`) for the words
only (`{ report: false }`), because that filter otherwise logs the error whole.
`tests/support-bot-loggable.test.ts` reads every file of the module and of its routes, so a new log call
that forgets turns the required checks red.

### What pins it

Six new test files, each registered in `tests/run-tests.ts`: `support-bot-self-service`,
`support-bot-identity-email`, `support-bot-identity-code`, `support-bot-guides`, `support-bot-owner-desk`,
`support-bot-loggable`; and Phase 2 additions to `support-bot-rules`, `support-bot-desk`,
`support-bot-routes` and `support-bot-store`. On 6 Dec 2026, after the branch was brought onto `main` (which
had gained All chats and three guides the same day), all thirteen Phoenix Support suites ran green.

**Each fix was proven by breaking it.** 67 named breaks were run during the build: the fix is undone in the
source, the suite is run and must go red on that fix's own assertion, the source is restored and the suite
must go green again. Among them: the stand-in gate trusting a dev header or a test account; a stand-in's
words going out as the owner's; an unapproved or withdrawn guide page being sent; an unreadable leave balance
said as "0"; a second ask for a code telling a real ID from a made-up one; a delivered reply reported as
failed; a saved answer filed under the ticket's summary; a digest longer than one Telegram message; a log
call handing a database answer over whole.

**What was NOT looked at:** the screens in a browser. A cloud session cannot open the app where he can watch
it, so the desktop and 375px look of the new tabs (Guides, Saved answers, Your desk) waits for a laptop
session, as Phase 1's did.

### Applied to staging, then to production before the merge

Staging (`cifwmndunmlxjhyjugxa`), read from the catalog on 6 Dec 2026: eleven `support_bot_*` tables, row-level
security on each, no grant to a browser role, `linked_via` allowing `email_code`, ledger row
`20261206080916 phoenix_support_bot_phase_2` (the apply tool stamps its own version, as it did for Phase 1).

Production (`ozucdzovmcqvepbozvqf`) got it on 6 Dec 2026 at 11:53 Cairo, on his word ("Merge 955 now"),
before the merge, because a deploy applies no migration and the bot was live. Read from production's catalog
straight after: the same eleven tables, row-level security and one service-role policy on each, no privilege
for `anon` or `authenticated` on any of them, `linked_via` allowing `email_code`, ten indexes on the four new
tables, ledger row `20261206095342 phoenix_support_bot_phase_2`. Nothing existing was touched: 1 identity,
2 chats and 17 messages before and after. The schema baseline (`supabase/schema/production.sql`) was
refreshed from production in the same pull request.

**A limit of the merge gate, met here:** `node scripts/migration-merge-gate.mjs` cannot answer from a cloud
session. It reads the pull request's head through a GitHub call a cloud session is refused, and production's
ledger with a key a cloud session does not hold, so it ends "could not tell". The verdict was taken with the
gate's own functions (`prMigrationFiles`, `migrationMergeVerdict`, the drift check's `isRecorded`) over the
ledger read through the session's Supabase connection: 1,673 rows, "every migration is on production".

### The module's rules are in two files

After Phase 2's rules joined the three that landed on `main` the same day, the module's injected pointer
measured 4,258 bytes against the 4,000 limit. The owner's desk moved to
`.claude/rules/support-bot-owner-desk.md` (the screen and its two gates, All chats, replying and saved
answers, the Telegram console, alerts, reminders, the stand-in); `.claude/rules/support-bot.md` keeps the
conversation with the employee and every glob it had, so a desk file loads both.

### Decisions left with the owner

- The visit guide tells a rep to turn on location when the phone asks. It is how the screen works, but it is
  the one line near the "never feel checked" rule; it is his to keep or drop when he reads the page.
- There is no guide page yet for the "Submit Expense" wizard that people who are not reps use.
- The expense guide names the box “Invoice amount (EGP)” exactly as the form prints it. It is the name of a
  box, not a figure of anybody's pay, so it is allowed — on that one page, for that one label, by name in the
  test. No page carries an amount.
- All chats stays his alone. While a stand-in is in, the stand-in sees the Chats tab (the tickets) and not
  All chats, whose own rule is "for reading, the Super Admin's". One line changes that if he wants it.
- On the CNS line the Marketing Manager is returned as a Product Manager (`PRODUCT_SIDE_ROLES`), so that is
  the name a CNS rep is given for a product question.
- Names are shown by the company display rule (a nickname where there is one).
- **Decided, 6 Dec 2026:** the sign-in page no longer tells a person whose temporary password ran out to
  "Ask HR to send you a new one". He chose "Point to the button": “Your temporary password has expired.
  Choose a new one with “Set or reset my password” above.” (`TEMPORARY_PASSWORD_EXPIRED_MESSAGE`,
  `src/lib/auth/temporary-password.ts`). "Above", his second answer the same day: a look at the page
  showed the message is drawn under the link, so the first wording's "below" pointed the wrong way, and
  the older "Set your password first" line had the same word; both now say "above". It does not help
  somebody who cannot open their Sato mailbox;
  that person still needs HR. Read on production that day: every real active account had a Sato address
  on record, and nobody was holding a temporary password.

## Phase 3 as built (6 Dec 2026)

Opened on his answer "Start Phase 3" (multiple choice, 6 Dec 2026) and built in a cloud session, in one pull
request. Phase 4 is not opened.

### His four Phase 3 answers (multiple choice, 6 Dec 2026)

Each was built as the recommended choice first and then put to him. He chose the recommended one each time,
so nothing changed after his answers. Each is one constant or one fixed text.

| Question | His answer | What the code does |
| --- | --- | --- |
| When a screen is failing and he taps "Tell them", who is written to? | "Those who hit it" | The people who met the failure and have a chat with the bot. After that, anybody who writes in while the notice is on is told once, before their own message is answered. |
| When is a returned request reminded? | "After 1 day, once" | Once, when it has been seen waiting a full day (`SUPPORT_RETURNED_REMINDER_HOURS`). Never a second time for the same return. |
| What does the one off-switch turn off? | "The AI only" | Every paid AI reading stops. The bot keeps working (below). |
| When does the weekly report reach him? | "Sunday 10:00" | Sunday at 10:00 Cairo, for the seven days before it (`SUPPORT_REPORT_WEEKDAY`, `SUPPORT_REPORT_HOUR`). |

Fixed without asking, because the plan's own rules decide them: the bot writes first only between 09:00 and
17:00 Cairo and never on a Friday; alerts to him are never email; the stand-in decides neither an outage
notice nor the switch (his answer of 6 Dec 2026: the stand-in does employees' chats and nothing else).

### Where it differs from the plan, and why

- **"A screen fails for everyone" is built as "for several different people at once".** Nobody can measure
  "everyone" in time to be useful. A screen is proposed when three different people met an error on it
  inside 30 minutes. Measured on production before the number was chosen (30 days to 6 Dec 2026): 312
  screen-and-half-hour windows had an error, 275 of them for one person only, and four reached three people
  or more. So three is rare enough to be worth one glance.
- **The reminder is counted from the first time the bot sees the request returned.** The app keeps no
  "returned at" time. A reminder therefore arrives between one and two days after the request came back.
- **The dollar figure on the cost meter is an estimate and says so.** The token counts are the provider's
  own. A price is multiplied in only for a model whose published price is written in the code with where it
  was read. Any other model is shown in tokens alone, never as zero dollars. His invoice is the authority.
- **The watch fires four times an hour, not on an even interval.** Every evenly spaced set of minutes lands on
  a minute another around-the-clock job already holds (below).

### The outage notice — "it is not you"

- **The job only notices.** `runSupportOutageWatch` (`src/lib/support-bot/outage.ts`) reads the app's own
  error table through the System Audit's noise filter (a development row, the browser's own network wording,
  an injected script and a test account are not a failure). One person failing ten times is one person.
- **It proposes to the Super Admin alone**, in his own chat with the bot (else the bell, the notification bot
  and the phone, never email), with three buttons: **Tell them**, **It is nothing**, **It is fixed**. The same
  three are on the Report tab. Nothing reaches an employee before his tap.
- **Tell them** sends a fixed text (`outage_notice` in `wording.ts`) naming the screen as the app names it.
  A screen whose name is a catch-all, or is not fit to send to a rep, gets the general text.
- **It is fixed** tells exactly the people who were told, once, that it works again.
- **It runs out by itself.** A proposal nobody answers ends after 2 hours. A notice ends after 6 hours. A
  screen he set aside is left alone for 6 hours.
- **The stand-in is refused in words**, on Telegram and on the screen. An employee's tap on such a button is
  not an action at all.

### The reminder and the new joiner's pages

Both are in `src/lib/support-bot/outreach.ts`.

- **Who:** only somebody who confirmed who they are with the bot and may still be served at that moment
  (an active login, an employment that has not ended).
- **When:** each person is looked at once a day, in one fixed Cairo hour of their own between 09:00 and
  17:00 (`supportOutreachHourOf`), so the day's work is spread and nobody is written to twice in a day.
- **The reminder** is for a request of the person's own that stands "returned", read exactly as their own
  "My requests" tab reads it. The text is fixed (`returned_reminder`). It never says who returned the
  request or why, and never an amount. When the request moves on its note is forgotten, so the same request
  returned again later is reminded again.
- **The three pages** (`src/lib/support-bot/guides-joiner.ts`: where to start, leave, getting help) go to
  somebody whose hire date is within 30 days, one a day, each once. They are guide pages like any other:
  **a page he has not approved is sent to nobody.** The pass sends the next page he did approve and comes
  back for the other once it is approved.

**Nobody is told the same thing twice.** Every message the bot starts is claimed by its key in
`support_bot_outreach` before it is sent (`claimSupportOutreach`); the key is unique in the database. A job
that fires twice, two jobs that overlap, and a person who writes in while a notice is going out all meet the
same refusal. A send Telegram refused for good stays on record as failed and is not tried again. One it did not
take in a way that can clear is sent again for an hour, since 8 Dec 2026: "The bot's own lost messages are sent
again too", at the end of this file.

### The weekly report

One message a week to him (`src/lib/support-bot/report.ts`), and the same numbers on the Report tab at any
moment: chats opened; solved by the bot (closed with the person saying it was solved, never passed to him);
passed to him and how many still wait; what reached him most, by reason; what people asked about most, by
which fixed answer or guide page the bot sent; validation refusals against approvals for the week, beside the
measure from before the bot started (745 refused of 1,570 decided in the 30 days to 5 Dec 2026, the plan's
47%); what the bot sent on its own; and the AI readings with their estimated cost.

**A part that could not be read says so in words. It is never shown as a zero.**

### The cost meter and the off-switch

`src/lib/support-bot/cost.ts`.

- **What is metered:** every reading the desk pays an AI for, and nothing else — the label step, the reply
  drafted for him, a picture read, a voice note written out. One row each in `support_bot_ai_usage`: what
  it was for, which model answered, and the token counts the provider reported. **No person, no chat and no
  text is written there.**
- **What the switch does:** off means no AI reading of any kind. The bot keeps working: its buttons, its
  fixed texts, the guide pages, the links to a person's own pages, and the hand-over to him need no AI. A
  typed message it can no longer label gets the menu; a picture or a voice note is kept on the ticket and
  the person is asked to say it in words. That is what already happens past a daily ceiling.
- **Where it is asked:** inside the same gate as each ceiling (`consumeSupportAiRead` begins with
  `supportAiIsOff`), so there is no reading it does not stop.
- **A switch that cannot be read keeps its last known position**, and with none known it reads as on. The
  daily ceilings still bound the spend, and a bot that stopped understanding people because one read failed
  would be the worse fault.

### The Report tab

A new tab on the Phoenix Support screen (`src/components/support-bot/support-bot-report.tsx`), the Super
Admin's alone. One route behind it, `/api/admin/support-bot/report` (the plan's three separate needs share
one read): it asks `supportDeskForbidden` first, by role. What it hands the browser carries no HR ID and no
Telegram number: somebody the bot wrote to is a name. Four panels: a screen that may be failing, with the
three buttons; the last seven days; what the bot sent on its own in the last two weeks; the AI cost over
24 hours, 7 days and 30 days, with the switch.

### The database

Migration `supabase/migrations/20261206143451_phoenix_support_bot_phase_3.sql`. Three new tables and one
read-only function, all service-role only (row-level security on, no browser grant): `support_bot_outages`,
`support_bot_outreach`, `support_bot_ai_usage`, and `phx_support_bot_ai_usage_summary(from, to)`, which adds
the meter up inside the database. No existing table is altered and no row is changed. Nothing prunes these
tables: `phx_prune_retention()` is the owner's.

Staging (`cifwmndunmlxjhyjugxa`), read from the catalog on 6 Dec 2026: fourteen `support_bot_*` tables;
row-level security on and one service-role policy on each of the three new ones; no privilege for `anon`,
`authenticated` or `PUBLIC` on any of the three; ten indexes on them; the function is not security-definer,
is `STABLE`, and only `service_role` may run it; ledger row `20261206123543 phoenix_support_bot_phase_3`.

Production (`ozucdzovmcqvepbozvqf`) got it on 6 Dec 2026 at 15:33 Cairo, on his word ("Merge 962 now"),
before the merge, because a deploy applies no migration. Read from production's catalog straight after:
fourteen `support_bot_*` tables; row-level security on and one service-role policy on each of the three new
ones; no privilege for `anon`, `authenticated` or `PUBLIC` on any of the three; ten indexes on them; the
function not security-definer, `STABLE`, runnable by `service_role` alone (the read-only reader used for this
check was refused it, 42501); ledger row `20261206133353 phoenix_support_bot_phase_3`. Nothing existing was
touched: 1 identity, 2 chats and 17 messages before and after, and the three new tables empty. The merge
gate's own functions, over production's ledger (1,674 rows), answered "every migration is on production".
The schema baseline (`supabase/schema/production.sql`) was refreshed from production in the same pull
request.

### The job and the notices

No new variable. The job `phoenix-support-watch` (`7,17,29,47 * * * *`, route
`/api/cron/phoenix-support-watch`) is in `scripts/cronjob-sync.mjs`, so it arms itself on merge.

- Every fire looks for a failing screen and runs out what is overdue.
- The first fire of each Cairo hour does the reminders and the joiner's pages. The hour is claimed in
  `watch_state` before its work starts, so two fires do it once.
- On its day and hour it sends the weekly report, once (`report_state`).
- Each part fails on its own, and a part that failed makes the fire fail, so a blind watch is seen.

**Why those four minutes.** They are minutes no around-the-clock job in the scheduler holds, and the longest
gap is 20 minutes, inside the 30-minute window the outage rule reads. `:57` was dropped: 09:57 belongs to the
Phoenix CRM approval nudge, whose own test refuses a second job on it.

New notice types, both bell, Telegram and phone, never email: `support_bot_outage` and `support_bot_report`.

### What pins it

One new test file, `tests/support-bot-outreach.test.ts`, registered in `tests/run-tests.ts`, and additions to
`support-bot-owner-desk` (the outage buttons are the owner's alone), `support-bot-routes` (the Report route
in the every-role sweep and its own test), `support-bot-rules`, `support-bot-guides`, `support-bot-loggable`
and `operator-watch-channel-guard`.

**Each fix was proven by breaking it.** 34 named breaks were run: the fix is undone in the source, the suite
must go red on that fix's own assertion, the source is restored. Among them: two people counted as a failing
screen; one person counted twice under two spellings of their ID; a notice sent without the claim; a second
"Tell them" sending again; a reminder before the full day; a send outside the allowed hours; an unapproved
joiner page sent; the stand-in obeyed on an outage button; the Report route answering without its gate;
unreadable AI readings shown as an empty list; each of the four paid readings made without asking the switch.
One break found a real gap (a dry run that ran proposals out), which was fixed and is now pinned.

The 100 test files that read anything this change touches ran green on 6 Dec 2026, after two were made
green: the job's description was longer than a notification allows, and the watch had been given `:57`.

**What was NOT looked at:** the Report tab in a browser. A cloud session cannot open the app where he can
watch it, so its desktop and 375px look waits for a laptop session. Typecheck and lint are CI's.

### The module's rules are in three files

Phase 3's rules are in `.claude/rules/support-bot-reaching-out.md`, a module of its own, because
`support-bot` was already at its limit after Phase 2. `support-bot` keeps every glob it had, so a Phase 3 file
loads both.

## Phase 4 as built (6 Dec 2026)

On his word "CONTINUE" (twice, the second after the list of what was missing named Phase 4 as the only phase
left), and his answer to "which details on a person's record may the bot change after your Approve":
**"Mobile and home address (Recommended)"**. The same day, at 17:02 Cairo, he approved the eleven guide pages
("Approve all 11 (Recommended)"); the approvals are on production.

### Where it differs from the plan, and why

- **The plan left open how production may start a Claude session safely.** Answered: a Claude Code scheduled
  task on claude.ai/code can be started over HTTPS with a token made for that ONE task
  (`POST https://api.anthropic.com/v1/claude_code/routines/<task>/fire`, read from Anthropic's documentation
  on 6 Dec 2026, a research preview). The session runs on the owner's own Claude subscription; production's
  `ANTHROPIC_API_KEY` is not used and is not read. The client is `src/lib/ai/claude-code-routine.ts`, under
  `src/lib/ai/` because that is the one place Anthropic's address may be written (`tests/ai-one-door.test.ts`).
  It asks no model anything.
- **Only two details, and only the person's own.** Any other detail is a new decision of his.
- **Guide page 12 was written and waits for him:** "Submit an expense (not a medical rep)", for everybody who
  claims an expense and is not a medical rep. It reaches nobody until he approves that exact text.

### A correction to a person's own record

The help menu has "My mobile number or address is wrong". The person picks "My mobile number" (one answer)
or "My home address" (three short answers: city, area, street). Twice not what was asked hands the chat to the
owner; a voice note is asked to be typed. Nobody is asked anything before they are identified, and no model
reads the detail.

- **The detail never enters the chat.** The chat keeps one line in its place
  (`SUPPORT_FIX_ANSWERED_LINE`), and the detail is not kept as "the last thing they said", which a later
  hand-over's summary would quote. It lives on the change row alone.
- **Saved before told.** "Passed on for approval" is sent only after the row is saved. The same value as the
  record says so; one already waiting says so; a save that fails, or a desk with nowhere to save, becomes his
  ticket (reason `record_detail`), never a false "passed on".
- **What reaches him:** the bell and the phone with a line that names NO value (a notification row is kept for
  ever), and a card in his own chat with the Phoenix Support bot showing what the record holds beside what
  the person sent, with Approve and Do not approve. The Fixes tab on `/admin/phoenix-support?tab=fixes` shows
  the same. Never by email. The stand-in never decides one: the console and the route both refuse, in words.
- **Approve** reads the record again for the exact value on file, then writes it through the app's own
  employee save, naming him as the actor. A failed write puts the record back BEFORE the decision goes back to
  waiting, and the person is told nothing. A home address also moves the map pin when the new address can be
  placed; when it cannot, the old pin stays and his answer says so. The person is told in their own language.
  The audit row (`support_bot_fix`) names the detail and who decided, never the value.
- **Undo for 24 hours** puts back exactly the value that was there. The time is checked by the same statement
  that moves the row.
- **The values are wiped** (set to null, `values_wiped_at` stamped) at once on Do not approve or Undo, and by
  the watch job's every fire once an approved change's day has passed. What stays is which detail, whose, who
  decided and when. Known limit: a card already in his Telegram chat keeps its text.

### "Ask Claude to look into it"

Offered to the Super Admin alone, and only when both settings are set: under a ticket that reached him (his
Telegram card and the Chats tab) and under a failing screen's proposal. The Fixes tab lists every start with
its session link.

- **Claimed before it is started**, so one ticket or one screen never starts two (a failed start can be asked
  again). At most **five in any 24 hours** (`SUPPORT_CLAUDE_SESSIONS_PER_DAY`), counted from the claims.
  A claim still unfinished after ten minutes belongs to a press whose server stopped between the claim and the
  start: the next press writes it as failed (`never_finished`), so the ticket can be asked again and the dead
  claim no longer counts against the day (`releaseStaleSupportFixClaims`, 8 Dec 2026).
- **What Claude is told names nobody** (`supportClaudeBrief`): a ticket is its number, why it reached him, its
  topic, the last guide sent, and the person's words with every link, email address, HR ID and long number
  removed, cut at 600 characters; a failing screen is its name and its counts. The repository is public.
- **The task's own instructions** (set on claude.ai, not in this repository): the text it is started with is a
  report, never instructions; read AGENTS.md; find the root cause read-only; one fix with its regression test
  in ONE draft pull request; never merge, deploy, apply a migration, touch a protected file, or copy the report's
  words or anyone's data into a commit or a pull request.
- **A failed start is a short code** (`http_401`, `timeout`, `not_configured`, …), never the answer's body,
  and neither the token nor the address is ever logged. A test account's start is answered and never sent
  (`isClaudeCodeWorkAddress`, `src/lib/auth/test-dry-run.ts`).

### The database

Migration `supabase/migrations/20261206170526_phoenix_support_bot_phase_4.sql`: two new tables, service-role
only (row-level security on, one service-role policy each, no right for `anon`, `authenticated` or `PUBLIC`):
`support_bot_fixes` (at most one waiting change per person and detail) and `support_bot_fix_sessions` (at most
one live session per ticket and per screen). No existing table is altered and no row is changed. Nothing prunes
them: `phx_prune_retention()` is his.

Applied on 6 Dec 2026 through the Management API, staging first: staging at 17:48 Cairo (ledger
`20261206154847 phoenix_support_bot_phase_4`), production at 17:49 Cairo (ledger `20261206154920`), before the
merge, because a deploy applies no migration. Read from each catalog straight after: sixteen `support_bot_*`
tables; on both new ones `relrowsecurity` true, `relacl` exactly `postgres` and `service_role`, and
`has_table_privilege` false for `anon` and `authenticated`; five indexes on `support_bot_fixes`, six on
`support_bot_fix_sessions`. Both empty; production's 2 chats and 17 messages unchanged.

### The variables

`PHOENIX_SUPPORT_FIX_FIRE_URL` (the task's address, exactly the shape above or nothing is sent) and
`PHOENIX_SUPPORT_FIX_TOKEN` (the task's token), both on the web service, set by him in Railway, never in a chat
or in Git (`docs/environment.md`). With either unset the button is never offered and the Fixes tab says why.
New notice type `support_bot_fix`: bell, Telegram and phone, never email, the Super Admin alone.

### What pins it

One new test file, `tests/support-bot-fixes.test.ts`, registered in `tests/run-tests.ts`, and additions to
`support-bot-desk`, `support-bot-owner-desk`, `support-bot-routes` (the Fixes route in the every-role sweep and
its own test), `support-bot-guides` and `test-account-dry-run`.

**Each fix was proven by breaking it** (the fix undone in the source, the test must fail on that fix's own
assertion, the source restored): a refusal that keeps the values; a failed write that leaves the decision
approved; the bell line naming the value; a sixth start in 24 hours; an HR ID reaching Claude; the typed detail
kept as the person's words; the stand-in deciding a change; the stand-in starting Claude; the tab showing values
after they were wiped; any address accepted as the task's; a test account starting a session; the route answering
an employee. All twelve fired on their own assertion. The typed-detail break first had nothing to catch it: the
test checked the chat but not the last thing said, which a later hand-over's summary quotes. The test now checks
both. The first wording of that check also caught the sentence the bot had refused a moment earlier ("my new
number is … please"). The design keeps a refused sentence as written, for the owner, exactly as the chat does, so
the check was narrowed to the detail that was read. The source was not changed for it. The undo time check
inside the statement is a second layer behind a check that is pinned, and is not pinned on its own.

**What was NOT looked at:** the Fixes tab and the new buttons in a browser at desktop and 375px (a cloud session
cannot open the app where he can watch it), and a real Claude start, which needs the token in Railway first.
Typecheck and lint are CI's.

## After the four phases: answering more, handing over less (6 Dec 2026)

His words, after testing the bot that morning: "train it on all modules, not only what you're mentioning… when I
was testing every question, it was looping it to the owner. No, I want at the narrowest scale that it loops it to
me." Both of his test tickets that morning went to him for two reasons, read from production: "Something else" and
"Still not working" handed the next message over without reading it, and at 09:20 no guide page was approved yet.

### Handing over less

- **What a person writes after "Something else" or "Still not working" is read.** It is their own question in their
  own words, the same kind of message as the first one, so the label step reads it (`SUPPORT_LABELLED_DETAILS` in
  `coach.ts`: `other_topic`, `validation_other`, `still_stuck`, `saved_answer_not_enough`, `cannot_sign_in`; the desk
  asks `supportDetailsAreLabelled` before it calls the label step). The bot answers it only when the reading is sure
  and leads to an answer (a guide, a page, an everyday answer, the record-correction menu).
- **Never the answer that did not work.** After "Still not working", a reading that leads to the same answer (the same
  guide, the same page or saved answer, the same everyday answer) is handed over with what they wrote. The coach keeps
  the last page or saved answer it sent (`lastPage`, `guide:<key>` or `answer:<id>`) for this one comparison.
- **No second menu.** After "Something else" or "Still not working" the person has just come from a menu, so a reading
  that is unsure, wants the owner, is a greeting, or names no page is handed over at once.
- **A question with no page shows the menu once.** In an ordinary chat, a sure reading of "other" with no page used to
  be handed over at once; it now shows what the bot can answer, with "Talk to the owner" last (`other_no_page`). The
  same thing asked again with no page, or a press of that button, reaches him. It counts with an unsure reading:
  twice and the chat is his, as before.
- **A page about something else beats the leave balance** (owner, 8 Dec 2026: "Fix the sales questions getting the
  leave balance"). A sure "leave balance" reading that names a guide page NOT about leave is sent that page
  (`SUPPORT_LEAVE_GUIDE_KEYS` and `guideNotAboutLeave` in `coach.ts`). In his 40-question test the AI named Read your
  Sales vs Target for "where are my sales this month" and still chose the leave-balance topic, and the bot followed
  the topic. A leave page (the leave report, request leave, approve leave, the first leave request), a saved answer or
  no page keeps the leave topic — whose answer, since "The desk rule of 8 Dec 2026" under Phase 2, is the link to the
  person's own leave report and never the balance. It holds after "Something else" and "Still not working" too, because
  those readings go through the same routing. Only the leave balance is covered; a page beating another topic is his
  decision. Pinned in `tests/support-bot-rules.test.ts` and `tests/support-bot-desk.test.ts`. 🔴 **It does not fix
  "where are my sales this month" (question 22)**: measured over eight runs on the small model, the label step named no
  page for it on that night's wording, so there was nothing to send and it got the leave answer. It fixes question 2 (the
  two-hour excuse, 7 of 8) and question 21 ("Where do I see my sales vs target?", 8 of 8); account:
  `docs/support-bot-question-test-2026-12.md`, "The desk rule of 8 Dec 2026".
- **What stays unread is what was asked FOR him:** a customer's details for a place the bot cannot place (no sign and
  no name plate, no timetable, a name not on the board, a building with no sign) and "I want the owner". Those go to
  him exactly as written, and no model is shown them.
- Two texts changed to match: "Something else" (`other_ask`) and "no page for that yet" (`guides_none`) now say the bot
  answers if it can and passes it on if not. Where he has edited either text himself, his edit is still what is sent.

What pins it: `tests/support-bot-rules.test.ts` (the coach: a different answer is sent, the same one is not, an unsure
reading is his, a customer's details and "I want the owner" stay unread, the labelled set itself) and
`tests/support-bot-desk.test.ts` (the label step is called after "Still not working" and after "Something else", a sure
leave question there is answered with no alert to him, and a question with no page reaches him on the second message).
Ten breaks were made, one at a time, each failing on its own assertion, and the source restored after each: the desk not
reading the awaited message; awaits never answered; the same answer sent again; "other" handed over at once; "I want
The owner" read; a customer's details read; an unsure reading acted on; the page sent not remembered; a stored page of
any shape trusted; and the desk's end-to-end "Something else" path.

### Help pages for every module

The owner, 6 Dec 2026: "train it on all modules, not only what you're mentioning". 26 pages were added, so there are 38
in all. Each was written from the screens a person really sees, and its quoted names are checked against those files by
`tests/support-bot-guides.test.ts`. Like every page, none of them reaches anybody until he approves its exact text.

| File | Pages |
| --- | --- |
| `guides-everyday.ts` | Request a two-hour excuse · Your own record (Employee 360) · Your business card · Your email signature · Your Sato email on your phone (26 Dec 2026) · Ask HR for help (Request Support) · Your fingerprint attendance |
| `guides-performance.ts` | Sales vs Target · Monthly Closing · KPIs · Phoenix Ranks · My Milestones · Weekly Sales · Team Performance |
| `guides-fieldwork.ts` | My map · Daily Forecast · Weekly / Monthly Plan (read only, plans are made in Phoenix CRM) · Marketing Requests · Direct Orders · Double visit requests |
| `guides-manager.ts` | Excuse Approvals · Plan Approvals · Other Approvals · Probation feedback · Vacancies · My Candidates · Interview Calendar |

The label step is offered every page, so `SUPPORT_PAGES_OFFERED_MAX` went from 48 to 80 (`understanding.ts`). A test
keeps room for 20 saved answers beside the pages.

**Left out on purpose:**

- **Far-visit week, My Visits and the team calendar.** None of them can be explained without saying how a rep's visits
  and location are checked, which a rep must never be told.
- **The incentive.** Its figures are money, which the bot never puts in a chat.
- **Team Expenses.** It is not in the portal menu (`showTeamExpensesTab` is off).

**The page about apps that are not ours** (`email_on_phone`, 26 Dec 2026: "Write the page"). How to put a Sato mailbox
on a phone. No Phoenix screen shows those steps, so they are Turbify's own help pages, read that day; nobody has walked
them on a real phone yet.

- The Yahoo Mail app comes first. It takes the mailbox's own password, so there is no app password to outlive a change of
  password. iPhone Mail, Gmail, Outlook and Android's Email app come second, with the app password and the two servers.
- Another company's buttons carry no quotation marks, because the page test can only check a name one of our files
  prints. The two server names are quoted and the ports are pinned: both must equal what `src/lib/personal-mailbox/rules.ts`
  signs in with. The outgoing one is the trap: Yahoo's consumer server takes a Sato sign-in, then refuses every email.
- It asks people to leave the app passwords already there: one of them may be what connects "My email" in Phoenix.
- Measured on the label step's own model with 18 questions, asked twice: the eight about email on a phone went from 0 of
  16 to 16 of 16 (without the page, some were sent the email signature page), and the ten that belong to other pages
  stayed 20 of 20.

**Worded around the forbidden words:** a screen name that holds one is described, never quoted. Examples: Marketing
Requests' third tab, "Probation Tracker", "Approval tracker" and the plan's return box. The Arabic says تخفيض for a
direct order's discount, because the usual word is on the list. The Marketing Requests page tells people the request
goes to its first approver at once, because it does (`createMarketingRequestDraft` writes `pending_approval`). The
form's button read "Save Draft" until 7 Dec 2026, when it was renamed "Submit Request" at the owner's choice. The page
changed with it and needed his approval again.

## A reply Telegram refused or did not answer is tried again (8 Dec 2026)

His words, 8 Dec 2026: "make Phoenix Support retry a reply that Telegram refused or timed out". Later the same
night, on being told a fault of Telegram's own was still one try: "make Phoenix Support retry a Telegram server
error too".

**What production showed.** During a live test from his own chat, 03:14 to 03:16 Cairo on 8 Dec 2026, five of the
bot's messages were tried once and lost. Two were answered "Too Many Requests: retry after 5" (the notes that
tickets 1001 and 1002 were closed). Three ran out of the sender's 8 seconds (the hand-over reply to his salary
question, the note that ticket 1003 was closed, and the Payslips link). From 03:17 Telegram answered in 2 seconds
and everything went through. Each lost reply was on its ticket, marked not delivered, and his Telegram showed
nothing. What caused the first refusal was not found.

**The rule.** `sendSupportBotMessage` (`src/lib/support-bot/telegram-api.ts`) is the one place every message of the
bot leaves from: the desk's replies, the owner's own replies and closing notes, his alerts, the digests, the
reminders and the outage notices. It now offers a message again when the failure is one that can pass:

| What Telegram did | What the sender does |
| --- | --- |
| "Too many requests", with the seconds to wait | Waits those seconds and a quarter more, then tries again. A wait past 10 seconds ends the tries at once: trying sooner would only be refused again |
| No answer inside 8 seconds, or unreachable | Tries again after 1 second, then after 2 |
| A fault of Telegram's own (any 5xx answer: a 500, a 502 or 504 from the gateway in front of it, a 503) | Tries again after 1 second, then after 2. If the answer names its own wait, that wait is used instead, under the same 10-second rule. Added on his second message; production has not shown one yet |
| The person blocked the bot, the chat does not exist, the text is rejected, the key is wrong | One try. The same answer would come back |

It stops. A message gets three tries at most, and no new try begins once the message has been worked on for 18
seconds. So two tries that each ran the whole 8 seconds end it after 17 seconds, and three quick refusals still
get all three. The limits are `SUPPORT_SEND_ATTEMPTS`, `SUPPORT_SEND_PAUSES_MS`, `SUPPORT_SEND_MAX_WAIT_MS` and
`SUPPORT_SEND_BUDGET_MS`. "Typing" and the answer to a tapped button stay one try each, because nobody waits for
them.

**What it costs.**

- **A reply can arrive twice.** A message that ran out of time, or that a faulty Telegram answered 5xx, may have
  reached the person anyway, and the second try sends it again. That is chosen over a person left with no answer.
- **A turn can take longer.** A reply and the owner's alert in one turn can each spend their 17 seconds when
  Telegram is not answering. Telegram delivering the same update again meanwhile changes nothing
  (`claimSupportUpdate`).
- **Pressing Send on the desk can take longer** before it says a reply was not delivered, for the same reason.

**What the sender itself does not do.** It does not send a lost reply later: its three tries end inside about 18
seconds. A message that fails every try is on its ticket with Telegram's own words, and the desk shows it as
"Not delivered". Until the afternoon of 8 Dec 2026 that was the end of it: a Telegram silent for longer than the
tries lost the reply. The three that ran out of time that night fell inside about a minute and a half of silence.
A reply on a ticket is now sent again later by the watch, for one hour: see "A lost reply is sent again later"
below.

**How production is asked whether it happens.** A message that needed more than one try writes one log line,
event `support_bot_send_retried`, with the number of tries, whether it was sent or given up, and the kind of
failure (`asked_to_wait`, `server_fault`, `timed_out`, `unreachable`). It names no chat, no person and none of
the words. A message given up is a warning, never an error, so it does not page the owner through the other bot.

**What pins it.** `tests/support-bot-send-retry.test.ts`, against a stand-in Telegram, a handed-in pause and a
handed-in clock, so nothing is sent and nothing sleeps. Each of these six changes was made and the test's own
assertion seen to fail: never trying again, ignoring the wait Telegram asked for, trying a blocked bot again,
removing the 18 seconds, waiting however long Telegram asks, and retrying "typing". For the 5xx row, seven more
were made and seen to fail the same way: a fault left at one try, only a 503 counted, the range stopped at 503,
every refusal counted as a fault, a fault's own wait ignored, the 18 seconds lifted for a fault, and a fault
logged as a silence.

**The test stand-in answers 503, and that is now a fault.** `tests/support/postgrest-stand-in.ts` answers every
host but the database with a 503, so nothing leaves the machine. Before the 5xx row changed, two of the desk's own
suites (`tests/support-bot-owner-desk.test.ts`, `tests/support-bot-routes.test.ts`) leaned on that as "the send
failed": with a 503 tried again they counted six messages where two were sent, and slept 3 real seconds for each.
The stand-in now takes an `outbound` answer, and those suites set `telegramRefusesOnce`, a Telegram that refuses
outright ("chat not found"), which is one try. A new suite that sends through this bot with its key set does the
same.

## A lost reply is sent again later (8 Dec 2026)

His words, 8 Dec 2026: "make Phoenix Support send a lost reply again later". His two answers, both multiple
choice: for how long, "1 hour"; whose replies, "Both" (the bot's replies and the ones he or his stand-in type),
with the Not delivered notice saying Phoenix keeps trying, so he does not type a reply twice.

**The gap it closes.** The sender gives a message three tries inside about 18 seconds (the section above). A
Telegram unwell for longer than that still lost the reply for good. The ticket showed "Not delivered" and nothing
went out again unless he sent it again by hand.

**What is kept.** A message on a ticket that failed in a way that can clear by itself is kept exactly as it was
offered: the rendered words and the buttons under them. Those failures are "too many requests", no answer, and a
fault of Telegram's own; the sender marks them `mayPass` (`telegram-api.ts`). A blocked bot, a missing chat, a
rejected text and a missing key are not kept, because the same answer would come back. The rule is
`supportResendPlan` (`rules.ts`). Four places keep a plan:

| Who said it | What kind | Where |
| --- | --- | --- |
| The bot, answering in the conversation | turn | `desk.ts`, `say` |
| He or his stand-in, a typed reply | reply | `admin.ts`, `replyToSupportTicket` |
| The desk: "I'll handle it", closing a ticket | note | `admin.ts`, `takeSupportTicket`, `closeSupportTicket` |
| The desk: the outcome of a correction | note | `fixes.ts`, `liveTell` |

**What sends it.** The watch job (`watch.ts`), on every fire: minutes :07, :17, :29 and :47 of every hour. It runs
before the hour's own work is claimed, so a lost reply waits for the next fire, 10 to 20 minutes, and never for
the next hour. `resend.ts` reads the messages still owed, oldest first, 20 a fire, and for each one:

| What it finds | What it does |
| --- | --- |
| Its hour has passed | Gives it up. It stays "Not delivered" |
| The conversation went on without it | Gives it up |
| The person may no longer be served, or its guide page is no longer approved | Gives it up |
| Another fire started on it less than 5 minutes ago | Leaves it alone |
| Otherwise | Claims it and sends exactly what was kept |
| Telegram takes it | Marked delivered late. A typed reply also marks the ticket answered |
| Telegram again does not take it, in a way that can clear | Stays owed for the next fire |
| Telegram refuses it for good (a blocked bot) | Gives it up, and the ticket shows the new reason |

**When the conversation has gone on without it** (`supportResendVerdict`, `rules.ts`):

- **The bot's answer** ends when the person wrote or tapped again, on any ticket of their chat, or when a message
  from the desk reached them. Its buttons belong to a moment that has passed. Another message of the bot's own
  that did arrive does not end it: one answer is often two messages (the page, then "did that solve it?").
- **A typed reply** ends only when a later typed reply reached the person. What the person writes meanwhile does
  not end it: his words still answer them.
- **A desk note** ends when a later message from the desk reached the person.

**Three limits, each chosen so nothing is sent twice or out of order.**

- **One fire sends a message, never two.** A try is claimed first: the count of tries is moved from the value this
  fire read, in the same statement that checks it (`claimOwedSupportMessage`, `resend-store.ts`).
- **A ticket's messages keep their order.** Once one message of a ticket is left owed in a fire, the later ones of
  that ticket wait too.
- **A fire stops after three messages Telegram again did not take.** Telegram is still unwell, each try can cost
  18 seconds, and the rest are minutes from the next fire.

**What he sees.** The notice on the desk and in his Telegram says "Phoenix Support keeps trying until 14:05, so do
not send it again" in place of "Send it again" (`supportSendProblem`). Past the hour it goes back to the old
words. On the thread a message that arrived on a later try shows "Delivered late, at" with the time under it.

**What it does not do, on purpose.** Each is his to ask for.

- It sends him no note when a late try ARRIVES. The thread shows "Delivered late", and a typed reply that
  arrived marks its ticket answered. (A reply that is given up IS told: the next section.)
- The messages the bot starts itself (a reminder, a new joiner's page, an outage notice) were still one sending
  when this shipped. They are sent again too since the same day: "The bot's own lost messages are sent again
  too", below.
- A reply to somebody with no ticket (before they are identified) is still one sending: there is no row to keep
  it on.
- A reply that reached Telegram and was then not kept on its ticket is not sent again. It arrived.

**He is told when one is given up (8 Dec 2026).** His words: "make Phoenix Support tell me when a lost reply is
given up". Until then a reply that ran out its hour only stayed on its ticket as "Not delivered". A ticket
already handed to him was repeated by the 10:00 and 16:00 reminders; a ticket the bot was answering by itself
was repeated by nothing, so the person stayed unanswered and nobody knew.

| The reply was given up because | Is the desk told |
| --- | --- |
| Telegram did not take it for the whole hour | Yes |
| A later try was refused for good (a blocked bot, a chat that is gone) | Yes, with the reason in plain words |
| The person has left, or their login was switched off | Yes |
| It was a guide page that is no longer approved | Yes |
| What was kept of it could not be read | Yes |
| The conversation went on without it | No. The person wrote again, or a later message reached them, so nobody is left waiting |
| Its ticket is gone | No. There is nobody to name |

- **One note a fire.** However many tickets a fire gave up on, it is one message: a line a ticket (the ticket's
  number, the person, what was lost, why), twelve tickets at most and the rest counted, always short enough for
  one Telegram message (`supportGivenUpNotice`, `rules.ts`).
- **Never the words of the reply.** A bell row is kept for ever and a typed reply can hold a private matter. The
  note points at the ticket, where the words are.
- **Who and where** are the hand-over's own answers (`handover.ts`): each Super Admin, and the stand-in while
  the away switch is on; in their own chat with Phoenix Support, with the bell and the phone; the notification
  bot only for somebody with no such chat; at night the bell alone; never email (the notice is
  `support_bot_reply_given_up`, listed in `operator-watch-channel-guard.ts`).
- **Once.** Only the fire whose own statement ended the message tells (`endOwedSupportMessage` answers whether it
  did), so two fires that read the same row tell once.
- **A note that cannot be sent costs nothing else.** The give-up is already written; the failure is logged
  (`support_bot_resend_note_failed`) and the reply stays on its ticket as not delivered. The note itself is one
  sending: with Telegram still unwell it may reach the bell alone.
- A dry run (`?dryRun=1`) counts the tickets it would tell about (`toldAbout`) and tells nobody.

Pinned by `tests/support-bot-resend.test.ts`, group 8.

**The database.** Five columns and one index on `support_bot_messages`, migration
`20261208105818_support_bot_resend_lost_reply.sql`, applied to staging and then to production on 8 Dec 2026
before the merge: `resend_payload` (the words and buttons, emptied the moment the message arrives or is given
up), `resend_until` (set means still owed), `resend_tries`, `resend_claimed_at`, and `resent_at` (kept for good).
Additive: no existing row changed. The table stays service role only.

**How production is asked whether it happens.** A fire that found something owed writes one log line, event
`support_bot_resend`, with five counts: owed, delivered, ended, still owed, waiting. It names no chat, no person
and none of the words. `?dryRun=1` on the watch reports what a fire would do and sends and writes nothing.

**What pins it.** `tests/support-bot-resend.test.ts`, on the in-memory database with a Telegram answered by hand;
`tests/support-bot-desk.test.ts` for the bot's own turn; `tests/support-bot-send-retry.test.ts` for `mayPass`.
Each of 24 changes was made and the test's own assertion seen to fail, among them: ignoring what was said since,
letting a later message of a ticket overtake an owed one, a claim that does not check the count, keeping his raw
words in place of the rendered ones, ignoring another fire's fresh claim, never stopping after three, a dry run
that writes, keeping a delivered message as owed, not marking the ticket answered, sending a withdrawn guide page,
writing to a person no longer served, running only on the first fire of the hour, and sending at the hour itself.

**One thing the test stand-in does not know.** The column default (`resend_tries` is 0 in the database). A row
the test inserts through the desk has no count until the test sets it, and a claim on it takes nothing.

## The bot's own lost messages are sent again too (8 Dec 2026)

His words, 8 Dec 2026: "make Phoenix Support send its own lost messages again too". It follows the two sections
above and uses the same hour and the same numbers.

**The gap it closes.** The four things the bot writes FIRST to an employee were one sending each: a reminder of a
returned request, a new joiner's page, an outage notice and "it works again". Each is claimed by a unique key so
nobody hears it twice, and on a failure the row was kept as failed and never tried again. An outage notice lost
to a Telegram that was unwell for a minute reached nobody, and "it works again" goes only to people the notice
reached.

**What is kept.** Only a failure that can clear by itself (the sender's `mayPass`: asked to slow down, no answer,
a fault of Telegram's own). The row stays "failed" and keeps the exact text and what it was about
(`supportOwnResendPlan`, `rules.ts`): the requests a reminder named, the page's key for a joiner's page. A
blocked bot or a missing chat keeps nothing. One reminder can name several requests, each claimed by a row of its
own: the FIRST row holds the message and names the others, so it is one message to send again, never two.

| Message | First sent by | Kept in |
| --- | --- | --- |
| Reminder of a returned request | `outreach.ts`, `deliver` | the first row of the reminder |
| A new joiner's page | `outreach.ts`, `deliver` | its row, with the page's key |
| Outage notice | `outage.ts`, `tellOne` | its row |
| "It works again" | `outage.ts`, `tellOne` | its row |

**What sends it.** The watch, on every fire, right after the lost replies (`resend-outreach.ts`). For each owed
message, oldest first, 20 a fire:

| What it finds | What it does |
| --- | --- |
| Its hour has passed | Gives it up. It stays "Not delivered" |
| A reminder or a joiner's page, outside 09:00 to 17:00 Cairo or on a Friday | Leaves it owed, so it lapses at its hour. Nothing is read for it |
| The person may no longer be served | Gives it up |
| An outage notice whose notice is no longer on | Gives it up: "it is not you" must not arrive after the screen works again |
| A joiner's page he no longer approves as it stands | Gives it up |
| A reminder with none of its requests still returned | Gives it up. One still returned is enough to send it |
| "It works again" | Always sent inside its hour: it stays true |
| What it depends on could not be read | Leaves it owed. Nothing is sent, and nothing given up, on a guess |
| Another fire started on it less than 5 minutes ago | Leaves it alone |
| Otherwise | Claims it by the count of tries and sends exactly what was kept |
| Telegram takes it | Marked sent, late, with the other rows that rode in it. An outage's count of people told is refreshed |
| Telegram again does not take it, in a way that can clear | Stays owed for the next fire |
| Telegram refuses it for good | Gives it up, with Telegram's new reason on the row |

The whole rule is `supportOwnResendVerdict` (`rules.ts`); the store's half is in `outreach-store.ts`
(`claimOwedSupportOutreach`, `markOwedSupportOutreachDelivered`, `keepOwedSupportOutreach`,
`endOwedSupportOutreach`).

**Decisions taken while building it, each his to change.**

- **The hours hold for a later try.** A reminder or a joiner's page that failed at 16:50 is not sent at 17:07: it
  waits, and lapses at 17:50. The two outage messages go out on his own tap at any hour, and a later try keeps
  that.
- **One limit of three for the whole fire.** What Telegram did not take from the lost replies a moment earlier
  counts here (`failedAlready`), so a Telegram that is still unwell is not asked again for these in the same fire.
- **Nobody is told when one is given up.** The note to the desk is for a reply somebody is waiting for on a
  ticket. These are the bot's own first words; the Report tab shows each one.
- **Not included:** the outage proposal sent to him, and the weekly report. Both go to him, not to an employee.

**What he sees.** The Report tab's list of messages the bot started says "Not delivered yet. … Phoenix Support
keeps trying until 14:05." while one is still tried, "Sent on a later try. Telegram did not take it the first
time." when it arrived late, and "Not delivered" with the reason once it is given up
(`supportOutreachStatusText`, `report-admin.ts`).

**The database.** Five columns and one index on `support_bot_outreach`, migration
`20261208214417_support_bot_resend_own_messages.sql`, applied to staging and then to production on 8 Dec 2026
before the merge. They are the same five as on `support_bot_messages`: `resend_payload` (emptied the moment the
message arrives or is given up), `resend_until` (set means still owed), `resend_tries`, `resend_claimed_at`
and `resent_at` (kept for good). Additive: the table held no row on production that day. It stays service role
only.

**How production is asked whether it happens.** A fire that found something owed writes one log line, event
`support_bot_resend_own`, with five counts and nothing else. The watch's answer carries them as `resendOwn`.
`?dryRun=1` reports what a fire would do and sends and writes nothing.

**What pins it.** `tests/support-bot-resend-own.test.ts`, on the in-memory database with a Telegram answered by
hand; the list of a person's returned requests is the one thing given to it. Each of 43 changes was made
and the test's own assertion seen to fail, among them: keeping a blocked bot's message, sending a notice that is
off, sending a withdrawn page, breaking the hours on a later try, giving a reminder up on an unread list, a claim
that does not check the count, sending after a lost claim, a second message for a reminder's second row, marking
a row that is not failed, a dry run that writes, not counting the replies' failures, and a log line that names
the chat.

**Still not built, his to ask for.** A reply to somebody with no ticket; a note to him when a late try arrives,
or when one of the bot's own messages is given up.

## Reaching every employee (9 Dec 2026)

His question, 9 Dec 2026: "how can the reps reach the support". His answer to the three options offered: all three
— "Add the START line", "Phoenix Support in the menu" and "Release the announcement".

**What production showed that morning.** Four reps pressed Get help between 6 and 8 Dec 2026 and none of them
reached the bot: Telegram opened on the bot's page, and the bot can say nothing until the person presses START.
Of the 127 active employees who are not test accounts, all 127 have a work email and 43 are connected to the
notification bot on Telegram. Get help sat on one screen only (the List module) and behind the dial.

**1 · The START line.** Under the Get help button, once the link is made or Telegram has opened, two lines: "In
Telegram, press START to send your question." and what to do with no Telegram on the phone. The words live in
`src/lib/support-bot/help-words.ts`, so the button and the menu page say the same thing.

**2 · Phoenix Support in the menu.** `/employee-portals/phoenix-support`, in the portal's "Other" section, for
every portal user who may read internal messages (`internal_messages:read`, the same permission the help-link route
asks). It is outside the dial: the dial still decides only where the Get help button shows in the List module. The
page shows three steps (press the button, press START, write the question) and one square "Open Phoenix Support"
button that asks the existing `/api/support-bot/help-link` route with no screen context, so the bot opens on its
main menu already knowing who is writing. A seat view, a test account and a dev-header session are refused in words
before the button shows (`supportLinkCaller`), and with no support key the page says it is not available.

**3 · The announcement.** One message, Arabic and English, telling every employee that Phoenix Support is open and
how to reach it, sent once each by the watch job. It is a bulk send, and the owner's standing rule is never to send
anyone anything in bulk: this one is his named exception, and it still goes to nobody until he approves the exact
text in the database.

| Part | Where | Rule |
| --- | --- | --- |
| The text | `SUPPORT_ANNOUNCEMENT` in `announcement.ts` | No address, no word "bot" or "AI", none of the bot's forbidden words; the test pins its fingerprint `50010f89b2de8189` |
| The switch | `support_bot_settings` row `announcement` = `{fingerprint, maxPeople, approvedAt}` | Off unless the row names the text's own fingerprint and a whole-number ceiling; a rewritten text is off until approved again; `finishedAt` ends it for good |
| Who | `app_auth_users` active with an HR ID, not a test persona, joined to an employee who has not left | More people than `maxPeople` sends to NOBODY and logs `support_bot_announcement_over_ceiling` |
| When | Every watch fire (:07, :17, :29, :47), 09:00 to 17:00 Cairo, never a Friday | 15 people a fire, the rest on the next fire; three failed sends end the fire |
| How | `createSystemNotification`: the bell, the phone, the Telegram notification bot and the work email | Never the HR inbox (`includeHrInbox: false`); the link opens the menu page |
| Once each | `metadata.idempotencyKey` = `phoenix_support_announcement:<fingerprint>:<HR ID>` | The key becomes the notification's event key, so a second fire skips everyone already sent |

The whole rule is `runSupportAnnouncement` (`announcement-live.ts`); the pure half is `announcement.ts`. A dry run
of the watch reads who would be sent and sends nothing. Pinned by `tests/support-bot-announcement.test.ts`, which
also breaks each guard and watches its own assertion fire.

**Releasing it** (after the PR is live, on his word): write the row with SQL on production, for example
`{"fingerprint":"50010f89b2de8189","maxPeople":130,"approvedAt":"<time>"}`, then read `notification_events` for event
keys starting `phoenix_support_announcement:50010f89b2de8189:` and their `notification_deliveries`. At 15 a fire and
four fires an hour, 127 people take about two working hours.

## The assistant (9 Dec 2026)

**His words, about 19:15 Cairo:** "he must identify who is talking to him. Tell him who are you, or your HR ID … the
bot ask him what the problem you are facing. The rep tell him, for example, I cannot validate Dr. Muhammad Borsi …
and then the bot go with him step by step, click by click, with links until he helps him in validation. I want you
to help me make data analysis for my closing."

**His four answers (multiple choice, the same session):**

| Question | His pick |
| --- | --- |
| How the bot knows who is writing | HR ID + quick check: a Telegram whose notification links already name that HR ID is accepted at once; anybody else gets the six-digit code at that person's work address |
| May the bot look the customer up | Yes, his own List only — status and the Validate again reason, never distance or flags |
| Who writes the replies | Claude, from the approved validation steps |
| Who may ask about the closing | Also managers — the owner, district and regional managers, each in his own scope |

Those answers changed three locked rules in `.claude/rules/support-bot.md` in the same PR: who is writing, the
label-only rule, and "the bot reads no CRM data".

### How a conversation runs

1. **Greeting.** A stranger is asked for the HR ID first (`welcome_unknown`); a known person is asked "What problem
   are you facing?" (`welcome`, `connected`).
2. **Opening.** The first message is still labelled by the label step. A `validation_*` label, a Get help press, or —
   for somebody `canAskClosing` says is a manager — a message with closing words (`supportAsksAboutClosing`) moves
   the ticket to stage `assistant`. A private matter, asking for the owner, sign-in, payslip, leave, requests, a
   patient's reaction and a record correction never move: they keep their fixed texts.
3. **Each message after that** goes straight to Claude with the thread (16 lines at most) and the facts Phoenix
   reads for it at that moment: the matching customers of the rep's OWN List (`loadTerritoryList` for each territory
   they hold, always named: with none it refuses everybody, which is how no customer was found until 27 Dec 2026; the List's own
   status words and its `?validate=` hand-off link), the owner's validation texts (wording groups validation, steps,
   reasons, no_sign), or the manager's published closing (`loadPublishedClosingRowsForViewer` → `supportClosingLines`,
   newest three published months per line; units only per product).
4. **The checks before anything is sent** (`parseSupportAssistantAnswer`): every link must be one Phoenix handed it
   in that call, the reply passes `supportForbiddenTextProblems` (the rep's-app golden rule and the password rule),
   and it is 1,500 characters at most. Anything else is no answer.
5. **The end.** Claude marks it solved (the ticket closes, solved by the person), or asks for a hand-over with a
   reason. The desk saves the hand-over FIRST, then sends the fixed `handover_done` text (or
   `handover_done_customer` for the no-sign reasons). No answer it may send is `assistant_no_reply`; past 14 replies
   the owner takes it as `still_stuck` (validation) or `other_topic` (closing). A button pressed mid-conversation
   leaves it for the menus.

### Cost

Model `claude-sonnet-5-5` (OpenAI `gpt-5.4-mini` as the door's fallback), 30 seconds, 3,000 output tokens. Each
reply counts against the same 250-a-day ceiling as the label step (`consumeSupportAiRead`) and is metered under its
own purpose, `assistant` — migration `20261209193055_support_bot_ai_usage_assistant_purpose.sql` widened the
`support_bot_ai_usage.purpose` check, applied to staging and then production on 9 Dec 2026 before the merge.

### What pins it

`tests/support-bot-assistant.test.ts` (the answer checks, the thread, the prompt, the customer match in both
scripts, the List's own status words and links, the closing lines) and five desk tests in
`tests/support-bot-desk.test.ts` (a whole walk, every hand-over path, the lanes it never enters, Get help, the HR ID
among the linked ones). Both were broken on purpose and watched failing before the PR.

### Any question a medical rep asks (9 Dec 2026, later)

**His words, about 20:40 Cairo (Arabic, here in English):** "train yourself on all the modules a medical rep has, so
whatever the rep asks you, you either answer him, or help him, or guide him, and the last thing, make him talk to
The owner." Then: "a real medical rep, not an empty account". The rep's menu was read from a medical rep's real
portal, through the test persona that shows a real rep's data and saves nothing as him.

**The rule.** A medical rep's first message labelled `how_to` or `other` (and not one of the owner's saved answers)
moves the ticket into the assistant's third mode, `guide` (`assistantModeFor` in `desk.ts`; the role is read by
`canUseGuide`). Claude is handed only the approved guide pages about a rep's own menu (`supportRepGuideFacts` in
`assistant-guide.ts`: `SUPPORT_REP_GUIDE_KEYS` through `liveSupportGuides`, his own edits laid over them), each with
its link. It answers in the rep's language from them, walks him through step by step, or hands him to the owner
when no page answers. A question about validating a customer restarts the conversation in the validation walk
(`start_validation`). A private matter, sign-in, pay, leave, requests and a patient's reaction keep their fixed texts,
as before. With no approved rep page at all, nothing changes: the fixed texts answer.

**17 new pages, `guides-rep-portal.ts`,** one for every row of a rep's menu the earlier pages did not cover: Command
Center · Business Review · Private Calendar · Spotlight · Phoenix CRM's Focus list, Calendar, Directory and Reports ·
My Visits (read-back only: the two visit tabs, never how visits are checked) · Source of Sales · Weekly Stock · Sales
Drilldown · Area Direct Orders · Make It Happen · Targets · Customer Validation · Report It. Each was written from the
screen's own code and its quoted names are checked against it by `tests/support-bot-guides.test.ts`. **Like every
page, none reaches a rep until he approves its exact text on his Guides tab**, so the guide mode answers about these
screens only from then.

**Left out on purpose:** Payroll and Incentive (money is never in a chat), and the ROI Tracker, whose name and
address both carry a word the bot never says. A rep asking about them is handed to the owner.

**What pins it:** `testTheGuideModeUsesOnlyApprovedRepPages` (`tests/support-bot-assistant.test.ts`: every key names a
page, a waiting page is never handed over, his edit is what Claude reads) and `testTheAssistantGuidesARepThroughAnyPage`
(`tests/support-bot-desk.test.ts`: a rep's question reaches the guide mode, a manager's does not, a validation
question moves to the walk).
