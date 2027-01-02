# Fino (فينو)

Fino is the phoenix who stands at the foot of the screen. A person presses the bird, asks a question in Arabic or English,
and gets the answer from their own data. The owner asked for it on 27 December 2026: a live assistant on each account's own
data, free. No AI writes or works out an answer; since 31 December 2026 a free one may say which question is meant, where he
is not sure ("Where he is not sure"). He was put live for the owner's account first, and opened
for all 16 other jobs on 28 December 2026, on the owner's word.

## What he answers

`src/lib/fino/questions.ts` is the whole list, with the marketing jobs' own beside it: questions that belong to a seat, and nine about
the person asking. Every question names its page on each side of Phoenix (`admin`, `portal`; null = that side has no such
page, and nobody on it is offered the question) and the seats it belongs to. The answer is that page's OWN function, asked
as the signed-in person. Fino works out no figure and holds no rule of any module.

| File | What is in it |
| --- | --- |
| `service.ts` | who may ask what, the HR Manager's questions and everybody's about themselves, the news |
| `closing-sources.ts` · `closing-answers.ts` | sales by month, product, area and rep, and the pharmacies: the published closing only |
| `sales-sources.ts` · `sales-answers.ts` | who closed, targets, incentives, stock, vacancies, coaching |
| `field-sources.ts` · `field-answers.ts` | Phoenix CRM, the KPIs, Phoenix Ranks, a team's leave |
| `team-sources.ts` · `team-answers.ts` | a manager's reps: frequency, coverage and unvisited customers, by name |
| `office-sources.ts` · `office-answers.ts` | marketing, finance, hiring, the CEO, the QPPV, the planner |
| `marketing/` | everything else on the menu of the Marketing, Group Product and Product Manager, in four groups |
| `hr/` | every HR page, for the Talent Acquisition seat and the HR Manager, in four groups |
| `queues.ts` | what waits for a person's decision, on their own side of Phoenix |
| `understand.ts` | what the typed words mean: the one decision, made in the browser |
| `reader.ts` · `ai-reader.ts` | where he is not sure: what the free AI is told, and what is taken from its answer |
| `how.ts` · `guides.ts` · `own-guides.ts` | how a thing is done, step by step |

A `*-sources.ts` file asks the page; a `*-answers.ts` file only words it. `may` is the page's own gate, and it is asked
twice: once to build the list, and again before every answer, so a question asked by hand gives nothing more. The owner is
offered every other seat's question whose page he can open, behind one press.

A rep who names a customer, alone or inside a whole sentence, gets that customer's card (`@customer:<id>`): the last three
visits and their products, this month's count, the next planned day, the class and the clinic hours. `customers.ts` finds
the name in the sentence and reads what is asked (`last`, `before`, `said`, `hours`, `next`, `count`, `where`,
`class`), which travels as `@customer:<id>.before` and decides the headline and the first rows. Only their own list is
searched, and the phone's Phoenix CRM lock closes it here as it does there. Every name in "still to visit", the plan,
today's clinics and "all my customers" (`mycu`) opens the same card.

A field manager's answer is the reps, and pressing one opens that rep's customers by name inside the box
(`@rep:<freq|cov|vis|plan|sale>:<HR ID>`, an `ask:` address in the cell). The press passes the team question's own gate again and
the rep is looked up in the page's own team, so a rep of another team is refused (`answerRep`).

Three readings that are easy to get wrong, all checked against production on 28 December 2026: "waiting for me since" is
the day the step opened, never the day the request was sent; an approved order with no sales month is one person's step
(`ownsDirectOrderBookingQueue`), whoever asks; and an approved request the CEO sees as unpaid includes the earlier months
(`carry=1`).

On deductions he says three things apart: what HR has published or released, what HR approved for a salary that is not out,
and the days the Daily Deductions checks list that HR has not decided on (`src/lib/deductions/published.ts`). The checks are
too slow to run for each question (up to 41 s), so a morning job keeps their result in `daily_deductions_found`, with no
amount, and the answer names the last day it covers. "What can cause a deduction?" lists the causes for the person's own job
(`src/lib/deductions/causes.ts`) and, for somebody who punches a device, their own hours.

A person's name typed in the box opens their card (`@<HR ID>`), for somebody the viewer's employee directory already shows.

A question he has no answer to is kept only when the person presses "Keep my question" (or Enter), thirty a day at most.
That list (`fino_missed_questions`) is where the next questions come from.

## He understands what they type

On 30 December 2026 the owner asked for every employee's question to be read and taught to him. Of 526 questions, the typed
ones were the trouble: 21 of 76 sentences opened the right thing. `understand.ts` now makes one decision for the box and for
the tests, in this order:

1. **They only talk** (`talk.ts`): a greeting, "what can you do", "how do I hide you". No figure is thrown at them.
2. **They have an idea** ("you can add …"): it is kept for the HR Manager, and not answered with a sales figure.
3. **The words name somebody or something**: the rep's own customer (`customers.ts`), a colleague (`named-people.ts`: "the plan
   of … today", "which customers does … not visit"), or a product ("sales of … in November"). Two who fit are asked back.
4. **They look for customers** (`whose-list.ts`): "all paediatric customers in Nasr City", "who has Dr …". The Directory's own
   gate and reach, for managers and the seats that read it. A rep is never told whose list a customer is on. A word nobody
   in the Directory has is left out and said to be; when it was one person's name, that comes first.
5. **They ask how** (`how.ts`): a guide. "How do I see my deductions" is answered by showing the deductions.
6. **One of his questions**, or he asks back, or says he has no answer.

A month or a quarter in the words travels with the question ("Q4", "شهر 12"). A month with no published closing says so and
gives the last published one; a quarter adds up its published months by value and names the ones that are missing.

The guides are Phoenix Support's own pages, shown only while the owner's approval of that exact text stands, and five short
ones of Fino's (`own-guides.ts`) for what Support has no page for: validating a customer, a customer with no signboard, opening
Phoenix CRM by fingerprint (only for the reps the lock is on for), changing one's own sent plan, and correcting or cancelling a direct order. The names of the
buttons they quote are checked against the screens in `tests/support-bot-guides.test.ts`. A new Support page needs an entry in
`HOW`, or `tests/fino-how.test.ts` goes red.

## Where he is not sure

The owner asked on 31 December 2026 for a free AI "at least to be able to understand them", then for the free key with the
most requests a day. `understand.ts` says `sure` when he knows every word that matters, or the words name somebody or
something of theirs. Otherwise the first line of the box is "Work out what I mean", and pressing it, or Enter, asks
`POST /api/fino/mean`. Nothing is asked while a person types, and the same words are asked once.

**What leaves Phoenix**: the typed words, at most 280 letters, and the titles of the questions that person may ask, with their
job title. The names he knows, whatever follows «دكتور», and any phone, e-mail or long number are taken out in the browser
first (`withoutNames`). A name he does not know, typed without "Dr", stays. No HR id, no figure and no answer is ever sent.
Cloudflare says it does not keep or train on what it is sent.

**What comes back** is one id, taken only when it is on that person's own list; the question is then asked through
`/api/fino/answer`, behind its page's own gate.

| Fino alone | The AI | What happens |
| --- | --- | --- |
| nothing, or the same | one | it opens, and "not what I meant" stands under it |
| another one | one | both are offered, the AI's first |
| one or more | none | his own are offered as a guess |
| nothing | none | "there is no ready answer", as before |
| any | away, slow (7 s) or used up | exactly what he did before it, and the box leaves it alone for ten minutes |

**Measured** on 31 December 2026, on 80 invented or renamed questions he was not sure of: he alone 52 right, the AI alone 65,
the AI with his own guesses beside the words 72. By the table above 61 opened right, 6 were offered with the right one among
them, 6 rightly had no answer, 3 opened wrong, 3 were offered without it and 1 wrongly had none. Where he was sure he was right
54 times of 54.

**The cost** is nothing: Cloudflare gives 10,000 units a day from midnight UTC, a question of a rep takes about 17, and the CV
search reads on the same allowance. So he stops at 400 a day and 40 a person (`FINO_READS_A_DAY`, `FINO_READS_A_PERSON`). The
busiest day so far had 74 typed questions. Groq's free key was as good and stops at 100 a day.

When Cloudflare retires the model the call fails, the AI board shows `fino_reader`, and he goes on without it. The next model
is one line (`CLOUDFLARE_TEXT_MODEL`), after the same measurement.

## Sales

Every sales answer is the published Monthly Closing (owner, 28 December 2026). `src/lib/sales/published-closing-rows.ts`
gives one viewer's rows, from the Sales vs Target page's own functions: their reach, the merged areas, who held the seat
that month, and the publication gate, which here holds for every role. The pharmacies come from the Source of Sales lists
and the Customer Count page, whose loaders read published closings only.

Pressing a name opens the level under it (`@cl:<view>:<level>:<line>:<code>`, and `@ph:<list>:<line>` for another line's
pharmacies): a line its products, a product its areas, an area its products, a district its reps, a rep what they sold.
The server looks the name up again in the asker's own rows, so a key typed by hand gives nothing more. On 28 December 2026
the totals equalled the published closing in all 15 published line-months, sales and target.

The three lines may be published on different days. Each line then shows its own last month, the answer names the months,
and a month with a line missing is not compared with a whole one.

## The marketing jobs

The Marketing Manager, the Group Product Manager and the Product Managers have an answer from every page on their portal
menu (owner, 28 December 2026). `src/lib/fino/marketing/` holds the four groups, each with its questions, its sources and its
answers: `kpis` (the reps' figures and customer potential), `visits` (visits, double visits, plans), `business` (return,
requests, awareness, orders) and `people` (approvals, the team, hiring, their own papers). The list in the box stands
under headings (`marketing/topics.ts`), because it is long.

A name that opens more is `pressMore(text, question, code)`. The press asks that question's gate again, and the group's
drill finds the code in the page's own rows for that person, or refuses. Weekly Sales is the one page he answers from
another source: the published closing, by the owner's order.

`tests/fino-marketing.test.ts` walks the portal's real menu for the three jobs. A page with no answer fails it, and so does
a page whose name, typed in the box, opens another page's answer.

## The HR jobs

The Talent Acquisition seat has an answer from every page on its menu, and the HR Manager, whose account is the Super
Admin's, from every HR page on his (owner, 28 December 2026: "now teach Fino the HR"). `src/lib/fino/hr/` holds four groups,
built like the marketing ones: `hiring` (candidates, CVs, interviews, WhatsApp, posts, offers), `records` (the chart, the files,
leavers, probation, devices, requests to HR), `time` (attendance, leave, calendars, plans, the approvals desk) and `pay`
(payroll, deductions, expenses, awards, coaching, safety reports). The headings are `hr/topics.ts`.

He names no money there but the amount of an expense claim and the trip rates of Outstation Policy: a payroll question says who, which reason, which step and how
many, and opens the page for the figure. Personal numbers (national ID, bank, insurance, phone) are said to exist or to be missing.

Some HR loaders write while they read. They are not called: a CV search keeps an audit row, opening a WhatsApp chat clears
its unread count, a payroll run's view settles parked decisions, the medical insurance list reads new ID cards, and the Expense Center looks up
new places for its map (the last two take a switch that turns it off). The answers read what is under them. The safety reports'
list keeps its audit line, because the module's own rule wants one for every reader.

`tests/fino-hr.test.ts` walks both real menus: a page with no answer fails, so does a page whose name opens another page's
answer, and so does an answer that names money. Typing the name of a page he has no answer for offers that page and no
longer the nearest question.

## He asks back

`src/lib/fino/clarify.ts` lists the questions that are about a month or a day (`FINO_PERIODS`), reads a period out of the
typed words in Arabic or English, and otherwise gives the browser the question to ask with up to three choices. The chosen
period is part of the question's address (`plan~2026-12-28`), is checked again on the server, and reaches the source as
`ask.when`. The same question about another month or day stands under every such answer. Two questions that fit almost
equally are both offered under "Which one do you mean?", and Enter does not choose for the person. Sales take a month or a
quarter when the words name one; the incentive has none to choose yet.

One question he knows and does not answer: whether unused leave moves to the new year. He says to contact HR, with no rule, no
figure and no date (owner, 31 Dec 2026), and no list offers it (`section: "typed"`).

## The rep's bell

`src/lib/fino/notices.ts` puts the bell's own notices in both languages. The question "What is new in my notifications?"
reads the newest 20. Beside the page he hears the list the bell is drawn from (`subscribePulseNotices`, about once a
minute) and tells what is new, once a day for each notice until it is opened. The bell's own badge follows within a minute.

## Fino Questions, the Super Admin's page

`/admin/fino-questions` lists every question asked of Fino in any job, newest first: who asked and their job, the answer they
were given in the language they read, the words they typed, and the stars. It filters by person, job, answer and day.
Nothing was kept before 28 December 2026: the reps' questions start that morning, the other jobs' from the release after. `src/lib/fino/asked.ts` writes `fino_asked` and reads it back. A question typed with no ready answer is listed once
the person keeps it, by the button or Enter; one left alone is not kept.

Above the questions stands his switch for each medical rep (`src/lib/fino/switch.ts`, `POST /api/admin/fino-switch`). He is on
until the Super Admin turns him off. An off rep has no Fino from the next page they load, and an open page loses him at the
next thing they ask. What he remembers of the rep stays, so turning him back on changes nothing else.

## Adding a question, or a seat

1. Add the line to `FINO_QUESTIONS`: both languages, the page, its address, and the other words that find it.
2. Add its entry in the right `*-sources.ts`: the page's own gate in `may`, the page's own loader in `answer`. A failed read
   throws. A loader that hides a failure behind an empty list is asked together with one that throws.
3. Add the sentences people type for it, in their own spelling, to `TYPED` in `tests/fino-understands.test.ts`: every ready
   question must still find itself.
4. Write the answer in the matching `*-answers.ts` as a pure function, both languages, and say in words what could not be read.
5. A seat hears him once the owner names it: add it to `FINO_SEATS` (`src/lib/fino/access.ts`). The owner hears
   what a seat hears with View as Seat, where Fino answers and keeps nothing.

## The morning news

`fino_people` keeps one row a person: the figures of the last day they came (ids and counts, no name and no amount). The
first opening of a day reads the figures again and compares. A page that is slow or fails is NAMED as not read and keeps
its old figure, so it is never compared as a zero and he never says that nothing changed over it. If no page answered, the
day is not kept and the next opening asks again. A kept line is given back only while the person may open its question. The very first day has nothing to compare, so the news starts the day after.

## The New Year wish

From 31 December to 3 January, the first time a person opens Phoenix, Fino walks in holding a gift, puts it down and wishes
them a happy new year by name, in Arabic and then in English (owner, 31 Dec 2026: "Yes, New Year Fino", "make today"). The
window is wider than the day because New Year's Day is often a day off. A press opens the gift: gold flies up and the party
hat inside lands on his own head. Left alone, it opens by itself after 20 seconds. The morning news waits for the gift, and
a birthday comes before both.

`newYearToWish` (`service.ts`) says which year is wished, and `fino_people.new_year_seen_on` that it was shown, so it is told
once a person and not once a computer. When that row cannot be read he says nothing: a wish that comes back on every page is
a nuisance. It uses only drawings he already had. The words in fire are the owner's own pictures, so a "Happy New Year"
in fire waits for one from him.

## How he stands and moves

`src/lib/fino/place.ts` is pure: where he stands, and where his words, his news and his box go beside him, for every
screen. He can be carried with the mouse or a finger. He is always on the ground: let go in the air he falls, and he is
upset about it. Only left and right are remembered, in that browser (`fino.place.v1`). The arrow keys move him too, and
"Put Fino back in his corner" is in his box.

He starts only after the page has loaded and is idle. If anything of his fails, he is not there and the page is untouched.
With less movement asked for in the system settings he stands still. On View as Seat he answers as that seat and keeps
nothing: no stars, no saved question, no news, no birthday and no New Year wish. A test account never has him.

## His drawings

`public/fino/art`: `h-*` are heads, `p-b_*` whole bodies, `p-n_*` bodies without the head, `fire-*` the words in fire. The
browser keeps them for a year, so a changed drawing goes in under a NEW name, and `tests/fino.test.ts` refuses a drawing
the engine asks for and the folder does not hold. The owner's own pictures and every prompt are in
`F:\Phoenix Workforce\Phoenix Bird Pictures`, from number 230 on.

## Optional single-account scenes

The optional special edition is separate from Fino's normal questions and answers. It defaults **off**; it is considered only with the exact server-side value `PHOENIX_FINO_SPECIAL_EDITION=true` and the account's HR ID in `PHOENIX_FINO_SPECIAL_HR_ID`. This repository is public, so that ID is never written in code, a test, a document, a commit message or a PR: it lives in the server's settings alone. The start endpoint verifies a real, freshly resolved signed-in session (not a recent session copy, dev identity, test persona or View as Seat), resolves that ID through a unique active `app_auth_users` mapping, and compares its login primary key to the signed session. The Super Admin and the CEO never qualify. An absent, ambiguous or failed mapping returns the ordinary experience. The dialogue catalog remains server-only; responses are dynamic and have `Cache-Control: no-store`.

The browser adds short scenes to the existing WebGL renderer, body poses, facial films and controls, not a second Fino. No new artwork, database schema, AI request, HR transaction or interaction report is introduced. The state is per existing Fino person key on this browser: story status, current Cairo day, daily dialogue-event count, recent scene identifiers and mute preference. No dialogue transcripts are stored. The assistant opens normally and interrupts unsolicited scenes; reduced-motion, sensitive routes (pay, discipline and medical pages, and every page about a person's file, offer, CV or leaving: `specialSensitivePath`), hidden/unfocused tabs, typing and visible dialogs inhibit proactive scenes. The existing rest control and the optional mute control remain available.

The private `/api/fino/special` route only returns eligibility; a special session rechecks on focus and every five minutes, and the sign-out event clears its personal payload. Account-keyed host remounts prevent the prior renderer being reused for a different identity. Remove or set the environment flag to `false` to restore standard Fino; an open renderer disables its scenes on revalidation. No data migration is necessary. Do not enable the flag until the real mapping and its role have been independently verified, full CI has passed, and isolated browser acceptance has checked both sidebar orientations, reduced motion and account transitions. The new pose compositions reuse the existing artwork and are not an assertion of newly drawn individual motions.
