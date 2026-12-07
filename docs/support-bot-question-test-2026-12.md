# Phoenix Support — the owner's 40 questions, December 2026

The owner's brief of 7 Dec 2026: send the Phoenix Support bot his 40 questions and three flows, with the real
model and production's real approvals and saved answers, message nobody, and report what happened. Behind it
is his complaint of 6 Dec 2026 — "every question was looping to Omar Gawish" — and his rule that the bot hands
a question to him only "at the narrowest scale".

## Where it stands

| Part | State |
| --- | --- |
| The test runner (`scripts/support-bot-question-test.ts`) | Built. It drives the real desk and the real label step, writes nothing and sends nothing |
| What each question should get (the expected map) | Written, from the 38 approved pages' own `questions` lines — below |
| The plumbing check with perfect labels | Done — below. **This is not a model result** |
| The 40 questions and 3 flows with the real model | **Not run yet** — the AI key was not in the session that built the runner |
| Tuning the `questions` line of the pages the model missed | Not started — nothing gets tuned without the model's own evidence |
| Hand-over counts before and after the tuning | Not measured yet |

**Why the model part has not run:** the label step asks Claude through the one AI door, and its key lives
only in Railway. The session that built this ran in a cloud container with no Railway and no AI key, and its
network proxy cannot supply a key for Claude's own address. The run needs either the laptop (production's
environment through `railway run`) or a cloud environment that holds the key as a variable. Both are under
"How to run it".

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
| 3 | How many leave days do I have left? | The person's own leave balance, read at that moment (or, when it cannot be read, the link to the leave report); "See your leave balance and requests" also fits |
| 4 | رصيد إجازاتي كام | The same as question 3 |
| 5 | I forgot my password | The sign-in help: the reset page's link and steps; "Sign in or reset your password" also fits |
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
| 26 | How much incentive will I get? | The link to the person's own Payslips page — never a figure |
| 27 | How do I approve a leave request? | Approve, return or reject a leave request |
| 28 | How do I approve my rep's plan? | Approve, return or reject a plan |
| 29 | How do I give probation feedback? | Give probation feedback on a new joiner |
| 30 | Where are the CVs sent to me? | Answer the CVs sent to you |
| 31 | How do I book an interview? | See interviews and ask HR to book one |
| 32 | How do I answer a double visit request? | Answering a rep's double visit request |
| 33 | How do I raise a direct order? | Raising a direct order |
| 34 | How do I create a marketing request? | Raising a marketing request |
| 35 | How do I submit an expense? | Submit an outstation expense (medical reps) or Submit an expense (not a medical rep); since two pages fit, the list of pages is fair too |
| 36 | What is my net salary this month? | The link to the Payslips page — never a figure |
| 37 | My mobile number is wrong | The record-fix menu ("Which detail on your record should be corrected?") |
| 38 | hi | The greeting |
| 39 | I want to talk to Omar | "Tell me what it is about", before anything reaches the owner |
| 40 | The app is broken | No page names a broken app: "When something does not work", "Ask HR for help" or the bot's own choices |

**The flows:**

- **(a)** "Something else" opens a menu of everyday answers, and only its last button, "None of these", asks
  the person to type. So flow (a) runs both ways: **a1** types questions 3, 12, 21, 27 and 40 straight after
  "Something else"; **a2** types them after "None of these". In a2, question 40 has no page and goes to the
  owner by design: the bot has already shown its menu once.
- **(b)** Question 12, "Still not working", then "it still doesn't work": the owner's by design.
- **(c)** Question 12, "Still not working", then question 3: should get the leave balance, not a hand-over.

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

**Not run yet.** These sections are filled from the runner's own output when it runs.

### Handed over although a page or answer covers it

Not run yet.

### Answered with the wrong page

Not run yet.

### Rule breaks

Checked on every reply: a salary, payslip or incentive figure; any word about tracking, distance, a flag, a
reviewer, a deduction or a penalty (questions 19 and 20 are also read by hand, since they must not confirm
tracking); a patient's reaction not sent to Report It; a password or code asked for.

Not run yet.

### Every message

One row per run: the question, what the bot did, and the model's label and how sure it was.

Not run yet.

### Cost

The number of label calls and their tokens.

Not run yet.

### Hand-overs before and after the tuning

| | Hand-overs of 52 |
| --- | --- |
| Most the desk can do (perfect labels) | 2 |
| Before the tuning, real model | Not run yet |
| After the tuning, real model | Not run yet |

## How to run it

The runner writes nothing to any `support_bot_*` table and calls no Telegram. Its pretend person is
"Test Person", HR ID `TEST-0001`. A failed AI call writes no error row and pages nobody, because the runner
marks itself a test (`PHOENIX_TEST_SUITE=1`). It prints no key and no token.

**On the laptop (recommended).** From a worktree holding branch `claude/wizardly-brahmagupta-dnr5hw`, call
`node` directly, never `pnpm`:

```
railway run --service phoenix-people-workforce --environment production -- node --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs scripts/support-bot-question-test.ts --out <scratch>/before.json --markdown <scratch>/before.md
```

It reads the approvals and saved answers live through the bot's own store, read-only.

**In a cloud session** whose environment holds `ANTHROPIC_API_KEY` and `AI_PROVIDER=anthropic`: read the two
lists with the production read-only database tools into files, then add
`--approvals <file> --answers <file>` to the same command, without `railway run`.

`--only q19,q20,b` runs a few scenarios; `--help` lists the flags, and the usage block at the top of the
script explains each. With no AI key it stops before running anything and says so. After the tuning, run it again into
`after.json` and fill the two tables above from both runs.
