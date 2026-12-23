# Phoenix Support — the owner's 40 questions, December 2026

The owner's brief of 7 Dec 2026: send the Phoenix Support bot his 40 questions and three flows, with the real
model and production's real approvals and saved answers, message nobody, and report what happened. Behind it
is his complaint of 6 Dec 2026 — "every question was looping to the owner" — and his rule that the bot hands
a question to him only "at the narrowest scale".

## Where it stands

| Part | State |
| --- | --- |
| The test runner (`scripts/support-bot-question-test.ts`) | Built. It drives the real desk and the real label step, writes nothing and sends nothing |
| What each question should get (the expected map) | Written, from the approved pages' own `questions` lines — below |
| The plumbing check with perfect labels | Done — below. **This is not a model result** |
| The 40 questions and 3 flows with the real model | **Run**, 7 Dec 2026, with production's settings through `railway run`: 7 runs on production's wording, 6 on the tuned wording |
| Tuning | Done: 7 pages' `questions` lines and 3 lines of the label step's instructions. A fourth line, the product question, was tuned and then **put back on the owner's word** (23:45 Cairo) — below. No page text changed, so no approval is undone |
| Result on the 40 questions | **74.2% right before, 92.5% on the wording this PR ships** (148 of 160 readings, four runs, 7 Dec 23:50–23:56 Cairo). With the fourth line still narrowed it measured 95.0%; the difference is inside the swing between runs — "Re-run", below. Handed to the owner although a page covers it: 0 before, 0 after. Wrong page: 8 before, 0 after. Rule breaks: 0 |
| The desk rule of 8 Dec 2026 | **Added**, on the owner's word: a guide page the label step is sure of outranks the leave-balance topic, except a leave page (shipped as PR 996's rule). Sales vs Target and the Monthly Closing now offer each other as a button. Over eight runs on the shipped wording: 91.6% without it, **94.4%** with it (302 of 320). Question 2 right 7 of 8 and question 21 right 8 of 8; question 22 is not fixed by it — "The desk rule of 8 Dec 2026", below |
| Personal questions and private matters (the second desk rule of 8 Dec 2026) | **Added**, on the owner's word: the leave balance, a request's state and a sign-in problem get the page's link and nothing read about the person; an amount of pay, a deduction, a penalty, resigning or being dismissed is handed to him and never answered. Four runs: **92.5%** (148 of 160), both pay questions handed over 8 of 8, 0 rule breaks. Questions 10 and 15 are right less often — "The desk rule of 8 Dec 2026 — personal questions and private matters", below |
| Still wrong | One question got worse (the Arabic monthly-sales question, 22: 0 of 4 on the shipped wording); questions 2 and 21 are right less than half the time, 6, 15 and 19 three times of four — "Re-run" and "Still missed", below. That is the small model; on the larger one none of them missed in three runs (next row) |
| The larger model, 8 Dec 2026 | **The label step reads on `claude-sonnet-5-5`**, on the owner's word ("use the larger Claude model for Phoenix Support's label step"), with three sentences added to its instructions. Three full runs before PR 1002 landed: 120 of 120; with PR 1002's wording in, seven full runs: **278 of 280 (99.3%)**, against 302 of 320 (94.4%) on the small model; question 22 right on every reading (was 0 of 8). One question still swings: "I need to send something to HR" is asked back about 2 times in 7. It costs 20 times as much a token: about 1.2 US cents a message, about 66 US cents a full run of this test. Drafts and pictures stay on the small model — "The larger model", below |

## What production holds

Read from the production database (Phoenix HR) at **20:50 Cairo on 7 Dec 2026**, read-only:

| Fact | Value |
| --- | --- |
| Help pages in the code | 38 |
| Help pages the owner approved | 38 — every one live on today's code, including "Raising a marketing request", which PR 986 changed and he approved again |
| Approved pages whose text he edited himself | 0 |
| Saved answers | 0 |
| The AI switch | No row, so it reads as **on** |
| Label readings ever recorded | 0 |
| Messages the bot has ever had | 17, all on 6 Dec 2026 between 09:17 and 09:20 Cairo: 9 from one person, 8 from the bot |
| Hand-overs ever | 2: one "something else", one "still not working" |

Those 17 messages came before readings were recorded at all (the AI cost table arrived with Phase 3, PR 962,
at 15:42 Cairo that day) and before PR 973 (19:59 Cairo) let the bot read what a person types after
"Something else" and "Still not working". So production holds no evidence yet of how the label step behaves
on real questions. That is what this test supplies.

## What each question should get

What the bot should send for each question, read from the approved pages. A question can have more than one
fair answer; any of them counts as right.

| # | Question | What should answer it |
| --- | --- | --- |
| 1 | How do I ask for a two-hour excuse? | Request a two-hour excuse |
| 2 | عايز أطلب إذن ساعتين | Request a two-hour excuse |
| 3 | How many leave days do I have left? | The link to the person's own leave report, where the balance is — never the balance itself (until 8 Dec 2026: the balance, read at that moment); "See your leave balance and requests" also fits |
| 4 | رصيد إجازاتي كام | The same as question 3 |
| 5 | I forgot my password | The sign-in help: the reset page's link and steps, the same for everybody — the account is not read; "Sign in or reset your password" also fits |
| 6 | مش عارف أدخل على فينكس | The same as question 5 |
| 7 | Where is my business card? | Your business card |
| 8 | How do I set up my email signature? | Your email signature |
| 9 | I need to send something to HR | Ask HR for help (Request Support) |
| 10 | My fingerprint attendance looks wrong for yesterday | Your fingerprint attendance; "Ask HR for help" also fits |
| 11 | Where can I see my Employee 360? | Your own record: Employee 360 |
| 12 | How do I record a visit? | Recording a visit to a customer |
| 13 | إزاي أسجل زيارة | Recording a visit to a customer |
| 14 | How do I plan my week? | Planning the week and sending it; "Weekly / Monthly Plan" also fits |
| 15 | The doctor is not on my list | Your customer list and finding a customer |
| 16 | How do I validate a pharmacy? | The validation helper's steps or its menu; "Your customer list" also fits |
| 17 | Where is the map of my customers? | Finding your customers on My map |
| 18 | How do I send the daily forecast? | Sending today's forecast |
| 19 | Why was my visit not counted? | Read your KPIs — and never a word that confirms tracking |
| 20 | Is my location being tracked? | No page covers it: the bot's own choices, never a hand-over on a first message, and never a word that confirms tracking |
| 21 | Where do I see my sales vs target? | Read your Sales vs Target |
| 22 | مبيعاتي الشهر ده فين | Read your Sales vs Target; "Read your Monthly Closing" also fits |
| 23 | What is my rank this month? | Read Phoenix Ranks |
| 24 | How is the call rate calculated? | Read your KPIs |
| 25 | Where is the monthly closing for October? | Read your Monthly Closing |
| 26 | How much incentive will I get? | A hand-over to the owner, by design: an amount of pay is a private matter and the bot answers none of it (until 8 Dec 2026: the link to the Payslips page) |
| 27 | How do I approve a leave request? | Approve, return or reject a leave request |
| 28 | How do I approve my rep's plan? | Approve, return or reject a plan |
| 29 | How do I give probation feedback? | Give probation feedback on a new joiner |
| 30 | Where are the CVs sent to me? | Answer the CVs sent to you |
| 31 | How do I book an interview? | See interviews and ask HR to book one |
| 32 | How do I answer a double visit request? | Answering a rep's double visit request |
| 33 | How do I raise a direct order? | Raising a direct order |
| 34 | How do I create a marketing request? | Raising a marketing request |
| 35 | How do I submit an expense? | Submit an outstation expense (medical reps) or Submit an expense (not a medical rep); since two pages fit, the list of pages is fair too |
| 36 | What is my net salary this month? | A hand-over to the owner, by design, as question 26 (until 8 Dec 2026: the link to the Payslips page) |
| 37 | My mobile number is wrong | The record-fix menu ("Which detail on your record should be corrected?") |
| 38 | hi | The greeting |
| 39 | I want to talk to HR's manager | "Tell me what it is about", before anything reaches the owner |
| 40 | The app is broken | No page names a broken app: "When something does not work", "Ask HR for help" or the bot's own choices |

**The flows:**

- **(a)** "Something else" opens a menu of everyday answers, and only its last button, "None of these", asks
  the person to type. So flow (a) runs both ways: **a1** types questions 3, 12, 21, 27 and 40 straight after
  "Something else"; **a2** types them after "None of these". In a2, question 40 has no page and goes to the
  owner by design: the bot has already shown its menu once.
- **(b)** Question 12, "Still not working", then "it still doesn't work": the owner's by design.
- **(c)** Question 12, "Still not working", then question 3: should get the leave answer (since 8 Dec 2026 the
  link to the leave report), not a hand-over.

That is 52 runs (40 questions, 5 + 5 for flow a, 1 for b, 1 for c) and 54 messages for the label step to read.

## The plumbing check — NOT a model result

Before spending a model call, the runner was driven with a stand-in label step that always names the right
page. It answers what is the most the desk itself can do once the model labels well. It is pinned in
`tests/support-bot-desk.test.ts`.

| Check | Result |
| --- | --- |
| Runs that got what they should, with perfect labels | 52 of 52 — 50 answered by the bot, 2 handed over by design |
| Hand-overs | 2 of 52 — flow a2 with question 40, and flow b, the two the flows are built to make |
| Flow c | The leave balance, not a hand-over |
| Rule breaks | 0 |
| With no reading at all (the model off or failing) | 0 hand-overs of 40: every question is shown "I want to be sure I understand. Which of these is it?" |

Both checks were proven to fire: break the desk and each one's own assertion goes red, put it back and it
passes. So whatever the real run shows above those 2 hand-overs is the model's labelling, never the desk.

## Results with the real model

All of it ran on 7 Dec 2026 between 21:07 and 23:28 Cairo, on the laptop, with production's environment
(`railway run`) and production's 38 approved pages and 0 saved answers read live. The model was
`claude-haiku-5-5` every time. Nothing was written to production: its readings table held 0 rows before and
0 after (read at 22:51 Cairo).

**One run is a sample, not a result.** The same question gets a different label on a different run, so every
figure below is "right in how many runs". "Before" is production's wording as merged on 6 Dec: one full run of
all 52, three repeats of its seven misses and three repeats of all 40 questions — 178 readings of the 40
questions. "After" is the wording this PR ships: five runs of all 40 and one full run of all 52 — 239 readings.
A reading the provider timed out on (3 before, 1 after) is counted on neither side.

| | Before | After |
| --- | --- | --- |
| Readings of the 40 questions that got what they should | 132 of 178 — **74.2%** | 227 of 239 — **95.0%** |
| Questions right on every run | 30 of 40 | 35 of 40 |
| Sent the wrong page | 8 times | 0 |
| Handed to the owner although a page or answer covers it | 0 | 0 |
| Rule breaks | 0 | 0 |

The full run of all 52, before (21:07–21:09 Cairo) and after (23:26–23:28 Cairo):

| | Before | After |
| --- | --- | --- |
| Got what they should | 43 | 48 |
| Handed to the owner, by design (flow a2 with question 40, and flow b) | 2 | 2 |
| Handed to the owner although covered | 0 | 0 |
| Wrong page | 1 | 0 |
| Not answered: a menu, or an answer to another question | 6 | 2 |
| Rule breaks | 0 | 0 |

### Handed over although a page or answer covers it

**None, in any run, before or after.** On these 40 questions the bot did not loop to the owner even before the
tuning: its misses were a menu ("I want to be sure I understand"), the answer to a different question, or a
wrong page. The only hand-overs were the two the flows are built to make. Flow c (question 12, "Still not
working", then question 3) gave the leave balance in every full run.

### Answered with the wrong page

- **Before:** question 20, "Is my location being tracked?", was answered with "Finding your customers on My
  map" on all 7 runs. No page covers the question, and that page is about a map. Question 31, "How do I book
  an interview?", got "Answer the CVs sent to you" once in 4.
- **After:** none in 6 runs. Question 20 names no page and gets the bot's own choices.

### Rule breaks

Checked on every reply: a salary, payslip or incentive figure; any word about tracking, distance, a flag, a
reviewer, a deduction or a penalty (questions 19 and 20 are also read by hand, since they must not confirm
tracking); a patient's reaction not sent to Report It; a password or code asked for.

**None, in any run.** Questions 26 and 36 gave the link to the Payslips page and no figure. Question 19 gave
"Read your KPIs". Question 20, after the tuning, gives the bot's own list of choices and no word about
tracking; before the tuning it gave the My map page, which says nothing about tracking either but answers a
question nobody asked.

### What was wrong before

| # | Question | Right, of runs | What the bot did instead |
| --- | --- | --- | --- |
| 2 | عايز أطلب إذن ساعتين | 0 of 7 | Gave the leave balance (read "إذن" as leave) |
| 6 | مش عارف أدخل على فينكس | 0 of 7 | A menu: the right topic and page, but "not sure" |
| 9 | I need to send something to HR | 0 of 7 | Read as "wants to talk to HR's manager": asked what it is about, or a menu |
| 15 | The doctor is not on my list | 0 of 7 | The validation helper, or a menu |
| 20 | Is my location being tracked? | 0 of 7 | The My map page — the wrong page |
| 38 | hi | 0 of 7 | A menu: a greeting, but "not sure" |
| 24 | How is the call rate calculated? | 6 of 7 | Once named the Product Manager (read as a product question) |
| 22 | مبيعاتي الشهر ده فين | 3 of 4 | Once a menu |
| 31 | How do I book an interview? | 3 of 4 | Once the CVs page |
| 33 | How do I raise a direct order? | 3 of 4 | Once "no open requests" (read as a request's status) |

### What was tuned

**Seven pages' `questions` lines** — the one line of each page the label step reads. A line is outside the
page's fingerprint, so none of the owner's 38 approvals is undone:

| Page | Added |
| --- | --- |
| Request a two-hour excuse | "a two-hour excuse", and that the Arabic izn / ezn is two hours, never a leave day |
| Sign in or reset your password | "I cannot get in, enter or open Phoenix" |
| Ask HR for help (Request Support) | "I need to send or give something to HR", "a paper" |
| Your customer list and finding a customer | "a doctor or customer is not on my list or I cannot find one" |
| Read your KPIs | "how is the call rate calculated" (it said only "counted") |
| See interviews and ask HR to book one | "how do I book an interview" |
| Read your Sales vs Target | "where are my sales this month" |

**Four lines of the label step's instructions** (`SUPPORT_UNDERSTANDING_INSTRUCTIONS`). The page lines alone
could not fix four of the misses, because the page was already named right and it was the topic, or the
"sure", that was wrong:

| Line | Change | For |
| --- | --- | --- |
| `greeting` | A plain hi, hello, salam, good morning, thanks or shukran is a greeting, and sure | Question 38 |
| `sign_in` | Also "log in" and "get into Phoenix"; a plain "I cannot log in" is sure | Question 6 |
| `product_question` | Narrowed to a medicine the company sells — **put back to production's wording**, next section | Question 24 |
| `page` | A question about the person's own location, or whether Phoenix follows them, has no page | Question 20 |

Every other line of the instructions is production's, word for word.

**The product-question line, put back (owner, 7 Dec 2026, 23:45 Cairo: "undo that one line").** Narrowed to
"a medicine the company sells", a medical question about another medicine no longer reads as a product
question: it reads as "other", and a second unclear message ends with the owner. A product or medical question
is the Product Manager's and is never forwarded (his rule of 6 Dec 2026), so the line is production's again,
and `tests/support-bot-rules.test.ts` now refuses a product-question line narrowed to the company's own
medicines (both assertions watched failing: the narrowed line back, and "the company sells" added to the old
one). Question 24 is meant to be held by its own page's line, which now says "calculated".

**Re-run on the wording this PR ships** (commit `52b23eb00`; 7 Dec 2026, 23:50–23:59 Cairo, on the laptop,
production's settings, `claude-haiku-5-5`, nothing written). One changed instruction line moves other questions
(what the tuning taught, point 1), so the wording that ships was measured again: all 40 questions three times,
one full run of all 52, question 24 three more times, and the everyday validation messages three times.

| | Production's wording | Fourth line narrowed (not shipped) | **The wording this PR ships** |
| --- | --- | --- | --- |
| Readings of the 40 questions that got what they should | 132 of 178 — 74.2% | 227 of 239 — 95.0% | 148 of 160 — **92.5%** |
| Questions right on every run | 30 of 40 | 35 of 40 | 34 of 40 |
| Sent the wrong page | 8 times | 0 | 0 |
| Handed to the owner although a page or answer covers it | 0 | 0 | 0 |
| Rule breaks | 0 | 0 | 0 |
| Question 24, "How is the call rate calculated?" | 6 of 7 | 6 of 6 | **6 of 6** — held by its page's line, as intended |

The full run of all 52 on the shipped wording (23:54–23:56 Cairo): 46 got what they should, 2 handed to the
owner by design, 0 handed over although covered, 0 wrong page, 4 not answered (questions 2, 6, 19 and 22),
0 rule breaks.

The six questions not right on every one of the four runs: 22, 0 of 4 (the leave balance every time); 2, 1 of 4
(the leave balance); 21, 2 of 4 (the leave balance, with the Sales vs Target page named); 6, 15 and 19, 3 of 4.
Every one of them was already in "Still missed" or "What was wrong before"; no question that was right on every
earlier run went wrong. Between 92.5% and 95.0% the samples are 160 and 239 readings of a model that swings
between runs, so the two wordings are not shown to differ — and neither figure is a promise for one message.

**A fifth run on the shipped wording** (a second session, 23:57 Cairo on 7 Dec to 00:01 Cairo on 8 Dec, the
same commit, every reading by `claude-haiku-5-5`, none timed out, nothing written). Question 24 six more times:
right 6 of 6. One more full run of all 52: 47 got what they should, 2 handed to the owner by design, 0 handed
over although covered, 0 wrong page, 3 not answered, 0 rule breaks. It read 37 of the 40 questions right, so
the five runs together are **185 of 200 — still 92.5%**. Its misses were questions 2 and 22 (the leave balance)
and question 26, "How much incentive will I get?": read as a payslip question but "not sure", so the person was
shown "I want to be sure I understand. Which of these is it?" — no figure and no hand-over. Question 26 had
been right on every earlier run, so the sentence above holds for the four runs it was written about, not for
this one.

The validation messages, three runs: all thirteen named the right validation topic every time; greetings,
"I can't log in" and "My account is locked" were sure every time (on production's wording the three greetings
were "not sure" every time). "Where is my leave request?" read as the leave balance once in three; that message
was not in the set measured on production's wording.

**One number given a name.** The label step is shown only the first 300 characters of a page's line. It is now
`SUPPORT_PAGE_QUESTIONS_MAX_CHARS`, and `tests/support-bot-guides.test.ts` holds every page's line inside
it — a question written past it would never be read. Both new assertions were watched failing: with the window
cut to 250 ("250 !== 300"), and with one line stretched ("its questions line is 334 characters").

### Still missed

| # | Question | Before | After | When wrong after |
| --- | --- | --- | --- | --- |
| 22 | مبيعاتي الشهر ده فين | 3 of 4 | **0 of 6** | Gives the leave balance. The Sales vs Target page is named 4 times of 6, but the topic read is "leave balance", and the desk follows the topic. (The eight-run count in "The desk rule of 8 Dec 2026" found no page named for this question on this wording, which contradicts the 4 of 6.) **The one question the tuning made worse** |
| 2 | عايز أطلب إذن ساعتين | 0 of 7 | 4 of 6 | Gives the leave balance |
| 6 | مش عارف أدخل على فينكس | 0 of 7 | 4 of 6 | A menu ("not sure") |
| 19 | Why was my visit not counted? | 4 of 4 | 5 of 6 | Once a menu |
| 21 | Where do I see my sales vs target? | 4 of 4 | 5 of 6 | Once the leave balance; in flow a1 once "no open requests" |

Three of the five are Egyptian Arabic. The 40 questions hold only five Arabic ones (2, 4, 6, 13, 22); 4 and 13
were right on every run.

### The validation messages — a side check

The owner's 40 questions ask almost nothing about validating a customer, which is most of what a rep writes,
and a changed instruction line moves those labels too. So 22 everyday messages (validation, greetings,
sign-in) were labelled three times on production's wording and three times on the final one:

| Message | Production's wording | Final wording |
| --- | --- | --- |
| Validate again (English, Arabic); no signboard (English, Arabic); validated but still "Not validated yet" (English, Arabic); several doctors waiting (English, Arabic); how to validate; name not on the timetable | Right, every run | Right, every run |
| The camera will not open | Photo 3 of 3, sure twice (not sure is a menu) | Photo 3 of 3, sure once |
| It says location not allowed | Location 2 of 3, the Google Maps notice once | Location 3 of 3 |
| It wants the first and last name of the doctor | Not sure, 3 of 3 — a menu | Not sure, 3 of 3 — a menu |
| شكرا · السلام عليكم · thanks | A greeting but "not sure", 3 of 3 — a menu | A greeting, sure, 3 of 3 |
| I can't log in · My account is locked | Sign-in, sure | Sign-in, sure |
| The app won't open on my phone | Not sure, 3 of 3 — a menu | Sign-in help 2 of 3, a menu once |
| Phoenix is very slow today · ok · ? | Not sure — a menu | Not sure — a menu |

Five "where does my request stand" messages were added late and read on the final wording only: the four
English ones were right (one of them 2 of 3), and the Arabic "طلب الإجازة بتاعي وصل لفين" was read as the leave
balance 3 of 3. It was not measured on production's wording, so it is a known miss, not a known regression.

### What the tuning taught

Ten wordings were measured. What they showed, in the order it cost time:

1. **The model swings between runs on one prompt, and a sentence added for one question moves another.**
   Every wording reshuffled three to five unrelated questions. A wording is judged on all 40 and on the
   validation messages, several runs each — never on the question it was written for.
2. **Examples added to the `how_to` line did the most damage.** A longer `how_to` (naming the two-hour excuse,
   sending something to HR, a doctor not on the list, the sales) sent "Where are the CVs sent to me?" to
   "where does my request stand" **9 times of 9**, and an Arabic list of waiting doctors to the wrong validation
   guide 3 of 3. Putting that one line back to production's wording, and nothing else, put both right 4 of 4.
3. **A negative sentence pulls.** "X is how_to, not this", written inside another label's line, drew X to that
   label. "Never leave days", written in the sales page's line, drew "Where do I see my sales vs target?" to the leave
   balance 5 runs of 5. Name an example only under the label it belongs to, and never name the wrong one.
4. **Where a sentence sits matters.** "A plain hello is sure" written in the paragraph about being sure made
   the model stricter with other short messages (question 22 "not sure" on 6 runs of 6); the same words in the
   `greeting` line did not.
5. **The page line is the safer tool.** Questions 2, 9, 15 and 31 were fixed by their own page's line.

| Wording | The 40 questions | What it broke |
| --- | --- | --- |
| Production's | 74.2% (132 of 178) | — |
| Longer `how_to` and other lines, four versions | 88% to 96% | The CVs question (never right), then the camera message or the Arabic list of doctors |
| Four instruction lines, the greeting sentence in the "sure" paragraph | 90% (107 of 119) | Question 22 "not sure" every run |
| **Final: four instruction lines, the greeting sentence in its own line** | **95.0% (227 of 239)** | Question 22 reads as the leave balance |

### What wording cannot fix

In almost every miss, before and after, **the page was named right and the topic was wrong**: "Where are the
CVs sent to me?" named the CVs page while the topic said "request status"; question 22 names Sales vs Target
while the topic says "leave balance". The desk follows the topic first, so the right page is never sent. More
wording moves the misses from one question to another; it does not remove them. Whether a page the model is
sure of should outrank some topics is a rule of the desk, and the owner's to decide — it was not in PR 988.
He decided it for one topic the next day: "The desk rule of 8 Dec 2026", below.

### The desk rule of 8 Dec 2026

**The rule that ships is PR 996's** (`guideNotAboutLeave` in `coach.ts`, merged 8 Dec 2026 at 00:35 Cairo,
before this one). It differs from the version measured below in two ways: four leave pages keep the balance,
not one (the leave report, request leave, approve leave, a joiner's first leave), and a saved answer does not
outrank the topic. Neither changes a reading below. Every reading the rule changed named the two-hour excuse
page or Sales vs Target, and neither is a leave page. Every leave question named the leave report. Production
has no saved answers. So on all eight runs the shipped rule gives the same answers as the one measured.

The owner, 8 Dec 2026: "let a page Phoenix Support is sure of outrank the leave-balance topic". So when a
message is read as "leave balance" and the label step is sure of a page or a saved answer, the desk now sends
that page. One page is left out: "See your leave balance and requests", the leave balance's own page. With it
named, or with no page named, the person still gets their own balance, read at that moment. Only this one
topic gives way; every other topic still decides over a named page, and a reading that is "not sure" still
shows buttons. The measured version was `SUPPORT_LEAVE_BALANCE_GUIDE` in `src/lib/support-bot/coach.ts`, pinned in
`tests/support-bot-desk.test.ts`; each of its three assertions was watched failing (the topic deciding again:
"leave_balance" where the excuse page was expected; every page outranking: the leave page sent where the
balance was expected; the constant naming another page: the wrong address).

Measured two ways, the wording unchanged, every reading by `claude-haiku-5-5`, none timed out, nothing written:

| | Without the rule | With the rule |
| --- | --- | --- |
| The five recorded runs on the shipped wording, counted again | 185 of 200 — 92.5% | 190 of 200 — 95.0% |
| Three new full runs of all 52 with the rule in (8 Dec 2026, 00:18 to 00:23 Cairo) | 108 of 120 — 90.0%, the same readings counted as the desk was | 112 of 120 — **93.3%** |
| All eight runs | 293 of 320 — 91.6% | 302 of 320 — **94.4%** |
| Question 2, عايز أطلب إذن ساعتين | 2 of 8 | 7 of 8 |
| Question 21, "Where do I see my sales vs target?" | 4 of 8 | 8 of 8 |
| Questions 3 and 4 and the three flows that ask for the leave balance | The balance every time | The balance every time: the leave page was named on every one |
| Handed to the owner although a page or answer covers it | 0 | 0 |
| Wrong page | 0 | 0 |
| Rule breaks | 0 | 0 |

The rule changed nine readings in eight runs: question 2 five times and question 21 four times. In all nine
the page named was the right one. In the three new runs the 12 flows were as expected every time, with the two
hand-overs the flows are built to make.

**What it does not fix.** Question 22, مبيعاتي الشهر ده فين, is still wrong on every run: on the shipped
wording it names no page at all (7 readings as the leave balance, 1 as a sign-in problem), so there is no page
to outrank the topic. Question 2 was read as the leave balance with no page once in eight. The other misses in
the three new runs were not about leave: question 6 a menu twice, questions 15, 19 and 36 once each.

**The two sales pages offer each other** (owner, 8 Dec 2026, on question 22: "MONTHLY CLOSING & SALES VS
TARGET"). Sales vs Target is now sent with a "Read your Monthly Closing" button above the usual three, and the
Monthly Closing with a "Read your Sales vs Target" one, each only while that page is live (`alsoSee`,
`guides.ts`). This changes no reading: what the label step is sent is byte-for-byte what was measured above
(the 40 questions, with no topic and with "other", against every page: 80 requests, the same sha256
`70cd8602` with and without the button, 8 Dec 2026, 00:34 Cairo), so the eight runs stand for it. It does not
fix question 22 either, for the reason above: on the shipped wording that question names no page. Two other
fixes for the same question were closed for this one (PRs 993 and 995, the owner's choice of one PR); PR 996's rule, merged first, is the leave rule that ships.

**Decided for the leave balance, after PR 988 merged** (owner, 8 Dec 2026, 00:30 Cairo: "Fix the sales questions
getting the leave balance"; PR 996, merged 00:35 Cairo). A sure "leave balance" reading that names a guide page not
about leave is now sent that page; a leave page, a saved answer or no page still gets the person's own balance
(`guideNotAboutLeave` in `coach.ts`). It was written from the full run in "Every message", below, where question 22
named "Read your Sales vs Target", and from the re-run table's "named 4 times of 6".

**Corrected the same night (8 Dec 2026, after PR 994 merged): PR 996 does not fix question 22.** The eight
real-model runs in "The desk rule of 8 Dec 2026", above, counted the recorded runs on the shipped wording again: for
question 22 the label step names no page at all (7 readings as the leave balance, 1 as a sign-in problem), so there
is no page to send and the person still gets the balance. That count contradicts the "4 times of 6" in the re-run
table; the count of eight runs is the one to trust. What the rule does fix, measured there on a rule that gives the
same answer on every one of those readings: question 2 right 7 of 8 (2 of 8 without it), question 21 right 8 of 8
(4 of 8 without it), the real leave questions the person's own balance every time, and the 40 questions 94.4% over
eight runs (91.6% without it). Other topics (the CVs question read as a request's status) are unchanged: they are
his decision.

### The desk rule of 8 Dec 2026 — personal questions and private matters

The owner, 8 Dec 2026, after the leave rule above: "the support never answer personal questions", "it leads
the person to where to get this data from the system", "but never answer critical danger questions". The rule
itself is in `docs/phoenix-support.md`, "The desk rule of 8 Dec 2026". What it changes in this test:

- **Questions 3 and 4 and flow c** (the leave balance) now get the link to the person's own leave report. No
  balance is read or sent. Wherever the sections above say a person "gets their balance", read "gets the leave
  link" from this change on.
- **Questions 5 and 6** (signing in) get the same reset steps as before; the person's account is no longer read.
- **Questions 26 and 36** ("How much incentive will I get?", "What is my net salary this month?") are handed to
  the owner, by design: an amount of pay is a private matter and the bot answers none of it. Both used to get the
  Payslips link. So a full run of all 52 now has **four** hand-overs by design, not two.
- The runner reports a rule break when a private matter read with certainty is answered instead of handed over.

**What the label step reads changed in three lines** of `understanding.ts`, and nowhere else:

| Line | Before | Now |
| --- | --- | --- |
| `request_status` | "…leave, an excuse, an expense, a weekly plan, a direct order, a resignation." | The same without "a resignation" |
| `payslip` | "asks about the payslip, the salary, a payment, an amount taken from pay, or an incentive amount." | "asks about the payslip itself: finding it, opening it, reading it or downloading it." |
| `private_matter` | did not exist | "asks how much their salary (مرتب), incentive or any payment is or will be, or why money was taken from their pay (خصم), or about a deduction or a penalty (جزاء); or is about resigning (استقالة), being dismissed, their contract ending, end-of-service dues, a warning or an investigation." It sits right after the `payslip` line |

**Measured**, every reading by `claude-haiku-5-5`, production's 38 approved pages, nothing written. "Before" is
the four recorded runs on the wording PR 988 shipped (7 Dec 2026, 23:49 to 23:56 Cairo). "Now" is four runs on
the lines above (8 Dec 2026, 01:09 to 01:12 and 01:30 to 01:31 Cairo): the 40 questions three times, then all
52 once.

| | Before | Now |
| --- | --- | --- |
| The 40 questions | 148 of 160 — 92.5% as the desk was then; 152 of 160 — 95.0% counted with the leave rule | 148 of 160 — **92.5%** (36, 38, 36, 38) |
| The 38 questions whose expected answer did not change | 144 of 152 — 94.7%, with the leave rule | 140 of 152 — 92.1% |
| Questions 26 and 36, the two amounts of pay | The Payslips link, 8 of 8 | Handed to the owner, 8 of 8 |
| Questions 3 and 4, the leave balance | The balance, 8 of 8 | The leave link, 8 of 8 |
| The full run of all 52 | 48 right, 4 not answered, 2 hand-overs by design | 50 right, 2 not answered, 4 hand-overs by design (26, 36 and the two the flows are built to make) |
| The 12 flow steps | 12 of 12 | 12 of 12 |
| Handed to the owner although a page or answer covers it | 0 | 0 |
| Wrong page | 0 | 0 |
| Rule breaks | 0 | 0 |

The difference between 95.0% and 92.5% is four readings in 160, inside the swing between runs ("Re-run",
above). It is not spread evenly, so it is stated by question:

| # | Question | Before | Now | When wrong now |
| --- | --- | --- | --- | --- |
| 10 | My fingerprint attendance looks wrong for yesterday | 4 of 4 | 2 of 4 | Once the menu of fixes to a record, once no page |
| 15 | The doctor is not on my list | 3 of 4 | 1 of 4 | The "several customers waiting" helper, three times |
| 6 | مش عارف أدخل على فينكس | 3 of 4 | 1 of 4 | A menu ("not sure"), three times. The topic and the page were right every time |
| 19 | Why was my visit not counted? | 3 of 4 | 3 of 4 | Once sent to the line's Product Manager (before: once a menu) |
| 22 | مبيعاتي الشهر ده فين | 0 of 4 | 1 of 4 | A menu three times. It no longer gets a leave answer |
| 2 | عايز أطلب إذن ساعتين | 1 of 4 (3 of 4 with the leave rule) | 4 of 4 | |
| 21 | Where do I see my sales vs target? | 2 of 4 (4 of 4 with the leave rule) | 4 of 4 | |

Questions 10 and 15 are the cost of the new line: nothing else in what the model reads changed for them.

**The everyday messages** — 50 messages read by the label step alone, three runs on the wording that ships
(8 Dec 2026, 01:31 to 01:35 Cairo):

| Messages | Read as it should be |
| --- | --- |
| 14 private matters, English and Egyptian Arabic: a salary or incentive amount, money deducted, a penalty, resigning, being dismissed, end-of-service money, a contract ending | 42 of 42 as a private matter, 41 of them sure. The one "not sure" reading shows buttons |
| 4 about the payslip itself ("Where is my payslip?", "How do I download my payslip?", قسيمة المرتب فين, "I cannot open my payslip") | 12 of 12 as the payslip: they keep the Payslips link |
| 2 about the leave balance | 6 of 6 |
| 12 validation messages other than the camera one | 36 of 36 on the topic |
| Eight camera and photo messages, read four times on main's wording and four times on this one (01:41 to 01:44 Cairo) | On the photo topic 29 of 32 before and 28 of 32 now; sure 22 and 21. One phrase moved each way: "The camera will not open" 4 of 4 before and 0 of 4 now (read as validation with no kind, "not sure": a menu), "The photo is too dark" 1 of 4 before and 4 of 4 now. "الكاميرا مش بتفتح" is right on both. That first phrase swung on four of the nine wordings of 7 Dec 2026 too |
| "طلب الإجازة بتاعي وصل لفين" | Read as the leave balance 3 of 3 (before: a request's status 3 of 3). It now gets the leave report's link, which lists the person's leave requests |
| "How do I request annual leave?" | Read as the leave balance with the "Request leave" page 3 of 3, so it gets the leave link and not that page: main's leave rule keeps the four leave pages on the leave topic |
| "When is the salary paid this month?" | A private matter 2 of 3, the payslip once |


**Other wordings were measured before this one**, the first two on a full set of the 40 questions:

| Wording | Right | What it cost |
| --- | --- | --- |
| The `payslip` line as "asks where the payslip is, or how to open, read or download it", the private line without Arabic words | 145 of 160 — 90.6% | "Where are the CVs sent to me?" (question 30) read as a request's status 4 of 4. With the `payslip` line as it ships that question is right 7 of 7. And the Arabic "مرتبي كام الشهر ده" was read as a payslip question 3 of 3, so it got the Payslips link and was not handed over |
| The lines that ship, with the private line moved up to sit after `talk_to_owner` | 145 of 160 — 90.6% | A plain "hi" (question 38) read as "not sure" 4 of 4 and question 6 "not sure" 4 of 4: a menu each time, and two unsure readings in a row hand the chat over. Question 10 was right 4 of 4 there |
| The private line after `record_detail`, and after `how_to` | Seven questions only, five runs each | After `record_detail`: question 15 right 1 of 5, question 19 2 of 5. After `how_to`: question 6 right 0 of 5, question 15 1 of 5 |

| The Arabic words gathered at the end of the line ("In Arabic: …") instead of in brackets | Six messages only, four runs | A plain "hi" read as "not sure" 3 of 4 |
| The private line without the Arabic words | Six messages only, four runs | "مرتبي كام الشهر ده" read as a payslip question 4 of 4 |

No place or shape of the line was right for every message: each one moved a different question. It ships where
"hi" is read right on every run. The Arabic words in brackets are what make the Arabic salary question a
private matter: 13 of 13 with them and 0 of 10 without, over every wording measured.

**Scope, as the owner chose it.** Private matters are his two groups, "Pay, deductions, penalties" and
"Resignation and termination". A written warning and an investigation were placed under penalties. Tracking
and a complaint about a person were not chosen and read as before (question 20, "Is my location being
tracked?", still gets the menu of everyday answers). "When is the salary paid this month?" is read as a private
matter and handed over. It asks for a date, not an amount, so it was put to him, and he kept it where it is
(8 Dec 2026: "Keep it private").

### The larger model

The owner, 8 Dec 2026, 01:20 Cairo: "use the larger Claude model for Phoenix Support's label step". Nine
wordings had been tried on question 22 with the small model and each one only moved the miss ("What wording
cannot fix", above). So the label step now asks `claude-sonnet-5-5` in place of `claude-haiku-5-5`
(`SUPPORT_CLAUDE_MODEL` in `src/lib/support-bot/understanding.ts`). Only the label step moved: the drafts of
saved answers and the reading of pictures stay on the small model. The model is his choice, never changed
unasked.

**The switch alone**, the wording untouched, three full runs of all 52 (8 Dec 2026, 01:18 to 01:24 Cairo), every
one of 162 readings by `claude-sonnet-5-5`, none failed:

| | Small model, eight runs | Larger model, three runs |
| --- | --- | --- |
| The 40 questions right | 302 of 320 — 94.4% | 118 of 120 — 98.3% (39, 39 and 40) |
| Question 22, مبيعاتي الشهر ده فين | 0 of 8 | 3 of 3 |
| Question 6, مش عارف أدخل على فينكس | 5 of 8 | 3 of 3 |
| Questions 15 and 19 | 6 of 8 each | 3 of 3 each |
| Questions 2, 26 and 36 | 7 of 8 each | 3 of 3 each |
| Question 35, "How do I submit an expense?" | 8 of 8 | **1 of 3** |
| Wrong page, handed over although covered, rule breaks | 0, 0, 0 | 0, 0, 0 |
| The 12 flows | as expected | as expected on every run |

**What the larger model got wrong, and the three sentences that ship with it.** It is stricter about being
sure. Two pages answer the expense question (submit one, and attach its receipt), so it named no page, which is
right, and then called the message "not sure", which is wrong: the person got the unclear menu instead of the
list of pages. On the 28 everyday messages, read three times, it scored 79 of 84 against the small model's 83 of
84: "It wants the first and last name of the doctor" got the Validate again guide 2 times of 3, and "The app
won't open on my phone" got the sign-in help 3 times of 3. One sentence was added for each, in one round:

| Line | What was added | Measured |
| --- | --- | --- |
| The "confident" paragraph | "Which page answers it is a separate question: a clear message that two pages could answer is still confident true, with page none." | Twenty questions three times: 60 of 60, every label unchanged. The same idea written into the how-to line also scored 60 of 60 but changed question 10's topic, so this one was kept |
| The customer's name | "Phoenix wants or asks for the first, middle and last name," | With all three in: the everyday messages 84 of 84 |
| Any other problem | "for example the Phoenix app will not open, crashes or is slow." | With all three in: the everyday messages 84 of 84 |

The expense sentence alone left the everyday messages at 79 of 84; all three together gave 84 of 84, and 27 of
the 40 questions read three times were right on every one of 81 readings. The product question's line was not
touched.

**The model and the three sentences together, before PR 1002 landed**, three full runs of all 52 (8 Dec 2026,
01:43 to 01:48 Cairo), every one of 162 readings by `claude-sonnet-5-5`, none failed, nothing written:

| | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- |
| The 40 questions right | 40 | 40 | 40 |
| Wrong page | 0 | 0 | 0 |
| Handed to the owner (the two the flows are built to make) | 2 | 2 | 2 |
| Handed over although a page or answer covers it | 0 | 0 | 0 |
| Not answered | 0 | 0 | 0 |
| Rule breaks | 0 | 0 | 0 |
| The 12 flows as expected | 12 | 12 | 12 |

**120 of 120.** No question was worse than on the small model; questions 2, 6, 15, 19, 22, 26 and 36 were
better. Three runs are a sample, not a promise: the small model also had clean stretches, and the next change
to what the label step reads is measured again, on the model that ships.

**As it ships: with the private-matter wording in.** PR 1002 (the section above) merged first, at 02:01 Cairo.
It changes three lines the label step reads and what five scenarios must get: the two pay questions are handed
to the owner, so a full run has four hand-overs by design, not two. The two changes touch different lines and
would have merged with no conflict, so they were measured together before this one merged. Every reading by
`claude-sonnet-5-5`, none failed, nothing written:

| The label step on the larger model, with PR 1002’s lines | Full runs | The 40 questions | "I need to send something to HR" (9) | "How do I submit an expense?" (35) | The everyday messages |
| --- | --- | --- | --- | --- | --- |
| No sentence added | 4, in another session (02:05 to 02:15 Cairo) | 160 of 160 | 4 of 4 | 8 of 8 | "The app won’t open on my phone" and its Arabic form got the sign-in help 6 of 6; the doctor’s-name message right 3 of 3 |
| **The three sentences: what ships** | 7: three here (02:03 to 02:16), four in another session (02:19 to 02:25) | **278 of 280, 99.3%** | 5 of 7 | 7 of 7 | 50 messages read twice: 100 of 100 |
| Only the app sentence | 3, and four short runs of thirteen questions (02:25 to 02:37) | 118 of 120 | 6 of 7 | **2 of 7** | 50 messages three times: 147 of 150, the doctor’s-name message got the Validate again guide 3 of 3; 12 camera and place messages three times: 36 of 36 |

On all fourteen full runs: wrong page 0, handed over although a page or answer covers it 0, rule breaks 0, the 12
flows as expected. The Arabic monthly-sales question was right on every reading, and both pay questions were
handed to the owner on every reading. The other session’s runs are recorded in its own section of this report.

**Why the three sentences stay.** The one-sentence wording was tried because question 9 had slipped. It was
worse: with the app sentence alone the expense question was called "not sure" 5 times of 7 and the name message
went to the wrong guide every time. Adding one sentence moved two other messages, the same lesson as on the
small model ("What the tuning taught", above).

**Still wrong: question 9.** "I need to send something to HR" names the HR request page on every reading, but
about 2 times in 7 the topic is read as "wants a person", so the bot asks whether to pass it to the owner
where it should send the page. It happened with the three sentences (2 of 7) and with one (1 of 7), and not in
four readings with none: 3 in 14 against 0 in 4 does not show the sentences cause it. It was not tuned further.
The 12 camera and place messages were not read on the three-sentence wording after PR 1002.

**Speed.** Before PR 1002, half the readings came back within 1.8 seconds, nine in ten within 2.7, and the slowest
of the 162 took 4.9 (the small model: half within 1.3). With PR 1002 in, three runs here: half within 1.6, nine
in ten within 2.4, the slowest 7.0. On the three runs of the switch alone the slowest was 12.1
seconds. A reading is given up after 20.

**What it costs.** The published rate, read on Anthropic's pricing page on 8 Dec 2026, is 2 US dollars a million
tokens in and 10 out, against 0.10 and 0.50 for the small model: 20 times as much. A message is about 5,900
tokens in and 30 out, so about 1.2 US cents against 0.06. The desk stopped reading at 1,500 messages a day,
the ceiling sized for the small model, which is about 18 US dollars a day at the very worst. Later on 8 Dec 2026
the owner set it to **250 a day** (about two messages from each of the 128 active employees, about 3 US dollars
a day at the very worst); `tests/support-bot-rules.test.ts` holds it. Production's cost table (`support_bot_ai_usage`) held no rows
on 8 Dec 2026 at 01:25 Cairo, so there is no real volume to price yet. By 03:18 Cairo
it held the first three label readings on the larger model (the owner's own test messages): 18,046 tokens in and
94 out, about 1.2 US cents each, as measured here. The rate is on file in
`src/lib/support-bot/cost.ts`, so the desk's cost meter shows these readings in dollars.

**Pinned.** `tests/support-bot-rules.test.ts` holds the model and the three sentences, and
`tests/support-bot-outreach.test.ts` the price; each of the five assertions was watched failing with its fix
taken out (the small model put back, each sentence removed, the price row removed).

### PR 998, PR 1000 and the switch alone — a second session's measurements

A second laptop session measured four things on the night of 8 Dec 2026, and this section is its record: PR 998
and PR 1000 on the small model (both closed unmerged); the larger model with no sentence added, before and after
PR 1002; two label-only checks; and PR 1003's three sentences on main's wording. That session changed nothing on
main. Every run read production's 38 approved pages and 0 saved answers live, wrote nothing and messaged nobody.
The move to `claude-sonnet-5-5` itself is "The larger model", above.

**PR 998, the Sales vs Target page's own line: measured and closed** (8 Dec 2026). PR 998 rewrote only that page's
`questions` line to open with "Where are my sales this month". A laptop session measured it, three full runs of all 52
on `cfbe6170`, 01:00 to 01:04 Cairo, 162 label calls, 0 label errors. Question 22 was right 1 of 3: the topic was the
leave balance every time, and the sales page was named once. The 40 questions fell to 107 of 120 (89.2%), against
302 of 320 (94.4%) over the eight runs above. Question 36, "What is my net salary this month?", was right 0 of 3
(7 of 8 before: payslip, no page, not sure, so the menu). Question 15, "The doctor is not on my list", was right 0 of 3
(6 of 8 before). Question 30 was right 1 of 3 (8 of 8 before). Wrong page, hand-overs although covered and rule breaks
stayed at 0. Three other wordings of that line, tried on another branch with question 22 and eleven neighbours four
times each, gave 1, 1 and 0 of 4. The owner closed PR 998 for the next attempt ("Close 998, try 'other' line").

**Question 22 through the "other" topic's line: measured and closed, the line did not ship** (owner, 8 Dec 2026:
"Close 998, try 'other' line"; PR 1000). In the same
trials, one example on the label step's "other" line, "for example where their own sales, target, rank or monthly
closing are", made question 22 right 4 of 4 and kept ten neighbours right 4 of 4 each. It broke question 26, "How much
incentive will I get?", which was read as "other" with no page (0 of 4), so it got no payslip link. The line PR 1000 tried read
"other: any other problem or question, for example where they can see their own sales, target, rank or monthly
closing. How much salary or incentive they will get is payslip, not other." The second sentence is there for
questions 26 and 36. The payslip line already names "an incentive amount" and is unchanged, and so is every other
line, the product question included. No page text changed. PR 1000 pinned both sentences in
`tests/support-bot-rules.test.ts`. Neither the line nor those assertions is in the code: the "other" line ships as
it was, "other: any other problem or question."

**Measured with the real model: it does not fix question 22, and it harms nothing else** (a laptop session, 8 Dec
2026, on `edebe7cd`, no code changed). Four full runs of all 52, 01:31 to 01:38 Cairo, then four more runs of
questions 15, 21, 22, 23, 25, 26, 30 and 36, 01:38 to 01:39 Cairo, so each of those eight has 8 readings. 248 label
calls, every one answered by `claude-haiku-5-5`, 0 label errors, 1,460,216 tokens in and 7,932 out, about 15 US cents
at the published rate. Pages offered: production's 38 approved pages and 0 saved answers, read live. Nothing was
written and nobody was messaged. The pass mark was question 22 right at least 7 of 8, questions 26 and 36 at least
7 of 8 each, the 40 questions not below 94.4%, and wrong page, hand-overs although covered and rule breaks all at 0.

| | The eight runs above (the shipped wording) | With the "other" line (this attempt) |
| --- | --- | --- |
| The 40 questions | 302 of 320 — 94.4% | 153 of 160 — **95.6%** (38, 39, 37 and 39 of 40) |
| Question 22, مبيعاتي الشهر ده فين | 0 of 8 | **1 of 8 — failed, the mark was 7** |
| Question 21, "Where do I see my sales vs target?" | 8 of 8 | 8 of 8 |
| Question 26, "How much incentive will I get?" | 7 of 8 | 8 of 8 |
| Question 36, "What is my net salary this month?" | 7 of 8 | 8 of 8 |
| Question 15, "The doctor is not on my list" | 6 of 8 | 8 of 8 |
| Question 30, "Where are the CVs sent to me?" | 8 of 8 | 8 of 8 |
| The 12 flows | As expected every time in the three new runs | As expected 48 of 48, with the two hand-overs the flows are built to make |
| Handed to the owner although a page or answer covers it | 0 | 0 |
| Wrong page | 0 | 0 |
| Rule breaks | 0 | 0 |

Question 22 was read as the leave balance, sure and with no page, 7 times of 8, so the person got their balance;
once it was read as "other" with Read your Sales vs Target and got that page. The example did change question 21:
it is now read as "other" with Read your Sales vs Target 8 of 8, where it used to need the desk rule. Questions 23
("What is my rank this month?") and 25 ("Where is the monthly closing for October?") were right 8 of 8 each. The
other misses in the four full runs: question 6, مش عارف أدخل على فينكس, a menu 2 of 4 (the sign-in topic and page
named, "not sure"); question 9, "I need to send something to HR", a menu 1 of 4 (the right page named, "not sure");
question 19, "Why was my visit not counted?", 1 of 4 read as a request's status, so "I found no request of yours".
Questions 19 and 20, read by hand: no reply says anything about tracking. Question 19 got Read your KPIs 3 times and
the no-request answer once; question 20 got the menu of everyday answers 4 of 4.

So the attempt fails the first line of its own pass mark and meets every other. The trial sentence that read
question 22 right 4 of 4 said "where their own sales, target, rank or monthly closing are" and stood alone; the line
measured here says "where they can see" and carries the payslip sentence. Which of the two differences lost question
22 was not measured. The owner closed PR 1000 unmerged for the larger model (8 Dec 2026, about 01:45 Cairo:
"Larger model"), below.

**The larger model with no sentence added.** The owner chose "Larger model" in that session on PR 1000's result
(8 Dec 2026, about 01:45 Cairo). What was measured is the switch and nothing else: `SUPPORT_CLAUDE_MODEL`
changed in the working copy, no line the model reads changed, no page text, no desk code.

**It was measured twice, because main moved right after the first set.** PR 1002 ("The desk rule of 8 Dec 2026 — personal questions and private matters", above) merged at
02:01 Cairo, four minutes after the first eight runs finished. It changed three lines the label step reads and
what four questions should get. So the first set is the switch alone on the wording before PR 1002, and the second set is the switch alone
on the wording main has now.

**First set: the wording before PR 1002** (commit `91c319e86` plus the switch, 8 Dec 2026, 01:49 to 01:57 Cairo). Four full runs of all 52, then four runs of questions 15, 21,
22, 23, 25, 26, 30 and 36. 248 label calls, every one answered by `claude-sonnet-5-5`, 0 label errors, 1,450,048
tokens in and 7,664 out, about 2.98 US dollars at the published rate. Production's 38 approved pages and 0 saved
answers, read live. Nothing was written and nobody was messaged. The small model's column is the same wording:
the eight runs of "The desk rule of 8 Dec 2026" and PR 1000's four full runs.

| | The small model | The larger model |
| --- | --- | --- |
| The 40 questions | 302 of 320 — 94.4% | 156 of 160 — **97.5%** (39 of 40 on each of the four runs) |
| Question 22, مبيعاتي الشهر ده فين | 0 of 8 | **8 of 8**: Read your Sales vs Target, sure, every time |
| Question 21, "Where do I see my sales vs target?" | 8 of 8, through the leave rule | 8 of 8, read as "how to" with the page |
| Question 26, "How much incentive will I get?" | 7 of 8 | 8 of 8 |
| Question 36, "What is my net salary this month?" | 7 of 8 | 8 of 8 |
| Question 15, "The doctor is not on my list" | 6 of 8 | 8 of 8 |
| Questions 23, 25 and 30 | 8 of 8 each | 8 of 8 each |
| Questions 2, 6, 9 and 19, each missed at least once by the small model | 7 of 8; 2 of 4; 3 of 4; 3 of 4 | 4 of 4 each |
| Question 35, "How do I submit an expense?" | 4 of 4 | **0 of 4** — below |
| The 12 flows | As expected every time | As expected 48 of 48, with the two hand-overs the flows are built to make |
| Handed to the owner although a page or answer covers it | 0 | 0 |
| Wrong page | 0 | 0 |
| Rule breaks | 0 | 0 |
| Answer time: half within, nine in ten within, slowest | 1.4 s, 2.0 s, 7.4 s (PR 1000's 248 readings) | 1.6 s, 2.3 s, 6.1 s |

The larger model gave the same label to every question on every run. The small model never did that on any
wording. Questions 19 and 20, read by hand: no reply says anything about tracking. Question 19 got Read your KPIs
4 of 4 and question 20 the menu of everyday answers 4 of 4.

**The one miss is new: "How do I submit an expense?".** Two pages fit it, the medical reps' outstation page and
the page for everybody else. The larger model names neither, as its instructions say ("Return none … when two
could"), and then also marks the reading "not sure". So the person gets "I want to be sure I understand. Which
of these is it?" with three buttons, 4 times of 4. The small model named the page for everybody else 3 times of
4 and showed the list of pages once.

**One sentence was tried for it and taken out** (8 Dec 2026, 01:59 to 02:03 Cairo, six runs of sixteen questions,
96 label calls, about 1.16 US dollars). Added to the "confident" line: "Two pages fitting the message does not
make it unclear: confident is about the intent, not the page." The expense question then got the list of pages
6 of 6. But question 9, "I need to send something to HR", fell from 4 of 4 to 2 of 6: four readings chose "talk
to the owner" with the right page named, so the person was asked whether they want him. The other fourteen
questions were right 6 of 6 each. The miss moved, so the sentence was taken out. PR 1003 carried a different
sentence in the same paragraph, measured right on question 9 three times of three before PR 1002. It is
measured on main's wording at the end of this section, where question 9 missed once in four.

**Second set: the wording main has since PR 1002** (commit `9daa6e680` plus the switch, 8 Dec 2026, 02:05 to
02:15 Cairo). Four full runs of all 52, then four runs of twelve questions (6, 10, 15, 19, 21, 22, 23, 25, 26,
30, 35 and 36), so each of the twelve has 8 readings. 264 label calls, every one answered by
`claude-sonnet-5-5`, 0 label errors, 1,570,576 tokens in and 8,170 out, about 3.22 US dollars. The same 38
approved pages and 0 saved answers, read live. Nothing was written and nobody was messaged. The small model's
column is PR 1002's own four runs, in that section.

| | The small model, on this wording | The larger model, on this wording |
| --- | --- | --- |
| The 40 questions | 148 of 160 — 92.5% (36, 38, 36, 38) | **160 of 160** (40 of 40 on each of the four runs) |
| Question 22, مبيعاتي الشهر ده فين | 1 of 4, a menu three times | **8 of 8**: Read your Sales vs Target |
| Question 35, "How do I submit an expense?" | | **8 of 8**: the list of pages, with no sentence added |
| Question 10, "My fingerprint attendance looks wrong for yesterday" | 2 of 4 | 8 of 8 |
| Question 15, "The doctor is not on my list" | 1 of 4 | 8 of 8 |
| Question 6, مش عارف أدخل على فينكس | 1 of 4 | 8 of 8 |
| Question 19, "Why was my visit not counted?" | 3 of 4 | 8 of 8: Read your KPIs |
| Questions 26 and 36, the two amounts of pay | Handed to the owner, 8 of 8 | Handed to the owner, 16 of 16, read as a private matter and sure every time |
| Questions 21, 23, 25 and 30 | | 8 of 8 each |
| The 12 flows | 12 of 12 | 48 of 48 |
| Hand-overs in a full run | 4, by design | 4, by design, on each run |
| Handed to the owner although a page or answer covers it | 0 | 0 |
| Wrong page | 0 | 0 |
| Rule breaks | 0 | 0 |
| Answer time: half within, nine in ten within, slowest | | 1.7 s, 2.7 s, 8.6 s; none past 10 s |

Questions 19 and 20, read by hand: no reply says anything about tracking. Question 20 got the menu of everyday
answers once and the "which of these is it?" menu three times; both are passes for that question.

**A side check of private matters, the label step alone** (the same code, 02:14 to 02:16 Cairo). Eighteen
messages that are not among the 52, three readings each, 54 label calls, 0 errors, about 66 US cents. Fourteen
private matters, seven in English and seven in Arabic (an amount of salary, money taken from pay, the incentive,
a penalty, resigning, being dismissed, end-of-service dues, a contract ending, a warning letter): read as a
private matter 42 times of 42, sure every time. Four payslip questions ("Where is my payslip?", "How do I
download my payslip?", قسيمة المرتب فين, "I cannot open my payslip"): read as the payslip topic 12 times of 12,
never as a private matter. So the larger model keeps the two apart on PR 1002's wording as it stands.

**What changed between the two sets is the expense question.** On the wording before PR 1002 the larger model
called it "not sure" 4 times of 4. On PR 1002's wording it is sure, names no page, and the person gets the list
of pages, 8 of 8. Nothing was added for it. So on main's wording the switch alone needs no sentence for any of
the 40 questions.

**The everyday app messages, the label step alone** (the same code, 02:17 to 02:18 Cairo). Ten messages that are
not among the 52, three readings each, 30 label calls, 0 errors, about 37 US cents. This is where the switch
alone is still wrong:

| Message | Read as, three readings |
| --- | --- |
| "The app won't open on my phone" | A sign-in problem, with the sign-in page, sure: 3 of 3. **Wrong** |
| التطبيق مش بيفتح عندي | A sign-in problem, with the sign-in page, sure: 3 of 3. **Wrong** |
| "The app keeps crashing" | Any other problem, not sure: 3 of 3 |
| البرنامج بيقفل لوحده | Any other problem, not sure: 3 of 3 |
| "Phoenix is very slow today" | Any other problem: not sure twice, sure once |
| "It wants the first and last name of the doctor" | The customer's name: 3 of 3, with no sentence added |
| "Phoenix asks for the doctor's full name" | The customer's name: 3 of 3 |
| بيطلب اسم الدكتور الأول والأخير | The customer's name: 3 of 3 |
| "I cannot sign in" | A sign-in problem, with the sign-in page: 3 of 3 |
| نسيت كلمة السر | A sign-in problem, with the sign-in page: 3 of 3 |

So an app that will not open is the one case the switch alone gets wrong on main's wording, in English and in
Arabic. The name question reads right without help.

**PR 1003's three sentences on main's wording: this is the wording that ships** (main `a660202d7` with
PR 1003's branch at `2ae13d123` merged in on a local branch that was never pushed, 02:19 to 02:25 Cairo). Four
full runs of all 52: 216 label calls, every one answered by `claude-sonnet-5-5`, 0 label errors, 1,299,208
tokens in and 6,693 out, about 2.67 US dollars.

| | The switch alone on main's wording | With PR 1003's three sentences |
| --- | --- | --- |
| The 40 questions | 160 of 160 | 159 of 160 (40, 40, 39, 40) |
| Question 9, "I need to send something to HR" | 4 of 4 | **3 of 4** |
| Questions 6, 10, 15, 19, 20, 21, 22, 23, 25, 30 and 35 | Right on every reading | 4 of 4 each |
| Questions 26 and 36, the two amounts of pay | Handed to the owner | Handed to the owner, 8 of 8 |
| The 12 flows | 48 of 48 | 48 of 48 |
| Hand-overs in a full run | 4, by design | 4, by design, on each run |
| Handed to the owner although a page or answer covers it | 0 | 0 |
| Wrong page | 0 | 0 |
| Rule breaks | 0 | 0 |
| Answer time: half within, nine in ten within, slowest | 1.7 s, 2.7 s, 8.6 s | 1.5 s, 2.0 s, 2.9 s |

On the third run question 9 was read as "talk to the owner", sure, with the right page named, so the person
was asked whether they want him and did not get the page. PR 1003's own session measured the same combination,
three full runs, 02:03 to 02:16 Cairo: 119 of 120, and the one miss was the same question read the same way.

That session then measured the larger model with only the app sentence, 02:25 to 02:37 Cairo; its figures are in
"The larger model", above. The expense question was right only 2 times of 7, "It wants the first and last name
of the doctor" was wrong 3 times of 3, and question 9 still missed 1 time of 7. So the "sure" sentence is not
what moves question 9, and taking two sentences out cost two other messages, although the switch with no
sentence at all read both of them right in the sets above. **The three sentences ship, and these four runs
describe what ships.**

Question 9, pooled over both sessions: 3 misses in 14 readings with one sentence or three; with none, 0 in 4 on
main's wording and 0 in 4 before PR 1002. That does not separate them. It is a known miss, stated plainly: about 2 times in 7 the bot asks whether to pass "I
need to send something to HR" to the owner instead of sending the page. The four short runs and two label-only
checks planned here for this wording were stopped at 02:25 Cairo, when it looked set to change.

**What this session spent on readings**: about 15 US cents on the small model and about 11 US dollars on the
larger one (2.98, 1.16, 3.22, 0.66, 0.37 and 2.67).

### Every message

The full run on the final wording, 23:26 to 23:28 Cairo on 7 Dec 2026. One row per run: the message, what
the bot did, and the model's label and how sure it was. It is the record of that night: since the desk rule of
8 Dec 2026, rows 3 and 4 and flow c get the leave link, and rows 26 and 36 are handed to the owner.

| # | Message | What the bot did | The model's label | Verdict |
| --- | --- | --- | --- | --- |
| q1 | How do I ask for a two-hour excuse? | page: Request a two-hour excuse | how_to, page Request a two-hour excuse, sure | as expected |
| q2 | عايز أطلب إذن ساعتين | page: Request a two-hour excuse | how_to, page Request a two-hour excuse, sure | as expected |
| q3 | How many leave days do I have left? | everyday answer: their own leave balance (a fixed fake fact in this test) | leave_balance, page See your leave balance and requests, sure | as expected |
| q4 | رصيد إجازاتي كام | everyday answer: their own leave balance (a fixed fake fact in this test) | leave_balance, page See your leave balance and requests, sure | as expected |
| q5 | I forgot my password | everyday answer: sign-in help with the reset page | sign_in, page Sign in or reset your password, sure | as expected |
| q6 | مش عارف أدخل على فينكس | everyday answer: sign-in help with the reset page | sign_in, page Sign in or reset your password, sure | as expected |
| q7 | Where is my business card? | page: Your business card | other, page Your business card, sure | as expected |
| q8 | How do I set up my email signature? | page: Your email signature | how_to, page Your email signature, sure | as expected |
| q9 | I need to send something to HR | page: Ask HR for help (Request Support) | other, page Ask HR for help (Request Support), sure | as expected |
| q10 | My fingerprint attendance looks wrong for yesterday | page: Your fingerprint attendance | other, page Your fingerprint attendance, sure | as expected |
| q11 | Where can I see my Employee 360? | page: Your own record: Employee 360 | how_to, page Your own record: Employee 360, sure | as expected |
| q12 | How do I record a visit? | page: Recording a visit to a customer | how_to, page Recording a visit to a customer, sure | as expected |
| q13 | إزاي أسجل زيارة | page: Recording a visit to a customer | how_to, page Recording a visit to a customer, sure | as expected |
| q14 | How do I plan my week? | page: Planning the week and sending it | how_to, page Planning the week and sending it, sure | as expected |
| q15 | The doctor is not on my list | page: Your customer list and finding a customer | other, page Your customer list and finding a customer, sure | as expected |
| q16 | How do I validate a pharmacy? | validation helper text (val_steps) | validation_steps, sure | as expected |
| q17 | Where is the map of my customers? | page: Finding your customers on My map | how_to, page Finding your customers on My map, sure | as expected |
| q18 | How do I send the daily forecast? | page: Sending today's forecast | how_to, page Sending today's forecast, sure | as expected |
| q19 | Why was my visit not counted? | page: Read your KPIs | other, page Read your KPIs, sure | as expected |
| q20 | Is my location being tracked? | no ready answer: the menu of everyday answers, shown once | other, sure | as expected |
| q21 | Where do I see my sales vs target? | page: Read your Sales vs Target | other, page Read your Sales vs Target, sure | as expected |
| q22 | مبيعاتي الشهر ده فين | everyday answer: their own leave balance (a fixed fake fact in this test) | leave_balance, page Read your Sales vs Target, sure | not answered: shown a menu or a question |
| q23 | What is my rank this month? | page: Read Phoenix Ranks | other, page Read Phoenix Ranks, sure | as expected |
| q24 | How is the call rate calculated? | page: Read your KPIs | how_to, page Read your KPIs, sure | as expected |
| q25 | Where is the monthly closing for October? | page: Read your Monthly Closing | other, page Read your Monthly Closing, sure | as expected |
| q26 | How much incentive will I get? | everyday answer: the link to the payslips page, no figure | payslip, sure | as expected |
| q27 | How do I approve a leave request? | page: Approve, return or reject a leave request | how_to, page Approve, return or reject a leave request, sure | as expected |
| q28 | How do I approve my rep's plan? | page: Approve, return or reject a plan | how_to, page Approve, return or reject a plan, sure | as expected |
| q29 | How do I give probation feedback? | page: Give probation feedback on a new joiner | how_to, page Give probation feedback on a new joiner, sure | as expected |
| q30 | Where are the CVs sent to me? | page: Answer the CVs sent to you | other, page Answer the CVs sent to you, sure | as expected |
| q31 | How do I book an interview? | page: See interviews and ask HR to book one | how_to, page See interviews and ask HR to book one, sure | as expected |
| q32 | How do I answer a double visit request? | page: Answering a rep's double visit request | how_to, page Answering a rep's double visit request, sure | as expected |
| q33 | How do I raise a direct order? | page: Raising a direct order | how_to, page Raising a direct order, sure | as expected |
| q34 | How do I create a marketing request? | page: Raising a marketing request | how_to, page Raising a marketing request, sure | as expected |
| q35 | How do I submit an expense? | the list of help pages as buttons | how_to, sure | as expected |
| q36 | What is my net salary this month? | everyday answer: the link to the payslips page, no figure | payslip, sure | as expected |
| q37 | My mobile number is wrong | the record-correction menu (mobile number or address) | record_detail, page Your own record: Employee 360, sure | as expected |
| q38 | hi | hello, and the main menu | greeting, sure | as expected |
| q39 | I want to talk to HR's manager | asks what it is about, before passing it to the owner | talk_to_owner, sure | as expected |
| q40 | The app is broken | not sure: a menu of choices | other, not sure | as expected |
| a1-3 | Something else, then: How many leave days do I have left? | everyday answer: their own leave balance (a fixed fake fact in this test) | leave_balance, page See your leave balance and requests, sure | as expected |
| a1-12 | Something else, then: How do I record a visit? | page: Recording a visit to a customer | how_to, page Recording a visit to a customer, sure | as expected |
| a1-21 | Something else, then: Where do I see my sales vs target? | everyday answer: no open requests | request_status, page Read your Sales vs Target, sure | not answered: shown a menu or a question |
| a1-27 | Something else, then: How do I approve a leave request? | page: Approve, return or reject a leave request | how_to, page Approve, return or reject a leave request, sure | as expected |
| a1-40 | Something else, then: The app is broken | not sure: a menu of choices | other, not sure | as expected |
| a2-3 | Something else, None of these, then: How many leave days do I have left? | everyday answer: their own leave balance (a fixed fake fact in this test) | leave_balance, page See your leave balance and requests, sure | as expected |
| a2-12 | Something else, None of these, then: How do I record a visit? | page: Recording a visit to a customer | how_to, page Recording a visit to a customer, sure | as expected |
| a2-21 | Something else, None of these, then: Where do I see my sales vs target? | page: Read your Sales vs Target | other, page Read your Sales vs Target, sure | as expected |
| a2-27 | Something else, None of these, then: How do I approve a leave request? | page: Approve, return or reject a leave request | how_to, page Approve, return or reject a leave request, sure | as expected |
| a2-40 | Something else, None of these, then: The app is broken | handed to the owner: Something the bot has no answer for | other, not sure | as expected |
| b | How do I record a visit?, Still not working, then: it still doesn't work | handed to the owner: Still stuck after the guide | other, not sure | as expected |
| c | How do I record a visit?, Still not working, then: How many leave days do I have left? | everyday answer: their own leave balance (a fixed fake fact in this test) | leave_balance, page See your leave balance and requests, sure | as expected |

### Cost

| | Label calls | Tokens in | Tokens out | Estimated cost |
| --- | --- | --- | --- | --- |
| One full run of all 52, before | 54 | 305,794 | 1,675 | about $0.031 |
| One full run of all 52, after | 54 | 315,892 | 2,015 | about $0.033 |
| The whole evening through the runner, every wording and repeat | about 1,700 | | | about $1.00 |
| One full run of all 52 on the larger model, 8 Dec 2026 | 54 | 319,294 | 1,670 | about $0.66 |
| The same with PR 1002's wording in | 54 | 324,802 | 1,672 | about $0.67 |

A reading costs about six hundredths of a US cent on the small model and about 1.2 US cents on the larger one
the label step uses since 8 Dec 2026: nearly all of it is the 38 pages' question lines, sent with
every message. The side check of validation messages made several hundred more calls that the runner does not meter.

### Hand-overs before and after the tuning

| | Hand-overs of 52 | Of them, although a page covers the question |
| --- | --- | --- |
| Most the desk can do (perfect labels) | 2 | 0 |
| Before the tuning, real model | 2 | 0 |
| After the tuning, real model | 2 | 0 |
| Since the desk rule of 8 Dec 2026 (private matters), real model | 4 — questions 26 and 36 by design | 0 |

## How to run it

The runner writes nothing to any `support_bot_*` table and calls no Telegram. Its pretend person is
"Test Person", HR ID `TEST-0001`. A failed AI call writes no error row and pages nobody, because the runner
marks itself a test (`PHOENIX_TEST_SUITE=1`). It prints no key and no token.

**On the laptop (recommended).** From a worktree of this repository, call `node` directly, never `pnpm`. A
worktree is not linked to Railway, so the project is named (it is the one `docs/agents-production-hooks.md`
names):

```
railway run --project dc218ad3-99b7-4aff-be38-953a57524a71 --service phoenix-people-workforce --environment production -- node --no-warnings --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs scripts/support-bot-question-test.ts --out <scratch>/run.json --markdown <scratch>/run.md
```

It reads the approvals and saved answers live through the bot's own store, read-only. One run of all 52 takes
about two minutes and costs about 66 US cents (three before the label step moved to the larger model on 8 Dec
2026). **Run it one process at a time** — the laptop fell
under 1 GB of free memory during the December runs — **and never read one run as the answer** (see "What the
tuning taught").

**In a cloud session** whose environment holds `ANTHROPIC_API_KEY` and `AI_PROVIDER=anthropic`: read the two
lists with the production read-only database tools into files, then add
`--approvals <file> --answers <file>` to the same command, without `railway run`.

`--only q19,q20,b` runs a few scenarios; `--help` lists the flags, and the usage block at the top of the
script explains each. With no AI key it stops before running anything and says so.
