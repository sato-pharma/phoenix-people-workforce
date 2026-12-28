---
paths:
  - "src/lib/fino/**"
  - "src/components/fino/**"
  - "app/api/fino/**"
  - "app/(admin)/admin/fino-questions/**"
  - "src/components/admin/fino-questions-view.tsx"
  - "src/components/admin/fino-rep-switches.tsx"
  - "app/api/admin/fino-switch/**"
  - "public/fino/**"
  - "docs/fino.md"
  - "tests/fino*"
  - "supabase/migrations/*_fino*"
---

# Module memory — Fino — the phoenix who answers from the person's own data

**Scope:** Fino at the foot of the screen: where he stands and how he is carried, what he says, the questions he answers and the gate of each, the morning news, the birthday, the stars, the four tables he keeps, and the page of what the reps ask him.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Account: `docs/fino.md`. His words, 27 Dec 2026: *"I don't want to pay, but I want it done right"*, *"he knows the data of this account only"*.

- 🥇 **HE ANSWERS FROM THE PAGE'S OWN FUNCTION, AS THE SIGNED-IN PERSON, WITH NO AI AND NO RULE OF HIS OWN** (`SOURCES`: `service.ts` and the `*-sources.ts` files beside it). A new question names its page on each side of Phoenix and its seats, asks that page's gate in `may` (the page's own role list, not only its key) and calls that page's loader; `mayAsk` adds the seat fences, is asked again before every answer, and filters the kept news lines.
- 🔴 **A FIGURE THAT COULD NOT BE READ IS SAID IN WORDS, NEVER A ZERO AND NEVER AN "ALL QUIET"** — "nothing is waiting" is said only when every queue answered (`countAwaitingMyActionItems` with `strict`), nobody is named while a source of the absence calendar is missing, and the news names each page it could not read; if none answered, the day is not kept and the next opening asks again.
- 🔴 **NO SALARY FIGURE IS EVER WRITTEN IN HIS BOX** — the payslip answer opens the page, and a deduction names the reason and the day, never the amount. Somebody may be standing beside the person.
- 🔒 **HE IS ALWAYS ON THE GROUND: LET GO IN THE AIR HE FALLS, AND HE GETS UP UPSET** (owner: *"he never stays hanging in the air; even if I throw him up he falls"*). Carried by mouse or finger; only left and right are kept (`src/lib/fino/place.ts`, `fino.place.v1`). Never bring back a spot in the air, and never make him laugh when he hits the ground.
- 🔒 **HE CALLS EVERYBODY BY THEIR FIRST NAME WITH "DR", AND SPEAKS TO A WOMAN AS A WOMAN** (`callText`; `{male|female}` in every Arabic line).
- 🔒 **HE IS ON FOR ALL 17 JOBS (owner, 28 Dec 2026: "open Fino for all 16 jobs"); A NEW ROLE JOINS WHEN THE OWNER NAMES IT** — `FINO_SEATS`, exactly the roles that have questions. A quiet morning says WHAT was compared (`quiet`): only the HR Manager's pages are all in the news. On View as Seat he answers as that seat and keeps nothing (`finoKeeps`); a test account never has him.
- 🔴 **A PAGE THAT NAMES ITS READERS ONE BY ONE STAYS THEIRS** — the training sheets, the planner, the receipt books and an order's sales month ask the person, never the role; and the Manager CV Engagement question is the hiring seat's alone, because the managers in it must never learn of the report.
- 🔴 **WHAT A PAGE HIDES, HE HIDES** — on the portal his list of pages is the frame's own menu (`FinoHost pages`), never the catalog, which names a rep the pages kept from him ("Suspicious"); and every question whose page is in Phoenix CRM asks the phone's fingerprint first (`crmClosedOnThisPhone`), an acting manager's too.
- 🔴 **HE NAMES PEOPLE AND CUSTOMERS, NEVER A CODE, AND NEVER A LEAVE TYPE TO A MANAGER.** AM, PM and pharmacies are never one number, in a headline or a line.
- 🔒 **AN ANSWER NAMES THE CUSTOMERS, NEVER A PERCENTAGE ALONE; A MANAGER GETS THE REPS, AND A PRESS ON ONE GIVES THAT REP'S CUSTOMERS** (owner, 28 Dec 2026: "not only % but reply with names"; "Field managers first"). `team-answers.ts`; the count beside a rep is the length of the list behind the name, and AM and PM with no visit stay two counts.
- 🔒 **HIS SALES ARE THE PUBLISHED MONTHLY CLOSING AND NOTHING ELSE** (owner, 28 Dec 2026: "source of truth is monthly closing published only"). `closing-sources.ts` reads `src/lib/sales/published-closing-rows.ts`, the Sales vs Target page's own rows, and drops an unpublished (line, month) with its target for every role, the CEO and the Super Admin too. Weekly Sales is never an answer: somebody who types it gets the closing. Values only, never boxes of two products added; the Training Manager gets shares only; a month with a line missing says which and is never compared with a whole one. A press opens the level below, always inside the asker's own reach.
- 🔒 **THE THREE MARKETING JOBS GET AN ANSWER FROM EVERY PAGE OF THEIR MENU** (owner, 28 Dec 2026: "be 100% he is answering from any module they have even if will think a little bit"). `src/lib/fino/marketing/`: questions, sources and answers in four groups, and a pressed name opens the level below (`pressMore`, `@mk:<question>:<code>`, the question's own gate asked again). `tests/fino-marketing.test.ts` reads the portal's own menu: a page added to it goes red until he answers from it, and until its name typed in the box opens that answer. A slow answer is fine, a thin one is not.
- 🔴 **WHAT A PERSON TYPES IS MATCHED IN `match.ts`, AND A FOREIGN WORD IN ARABIC LETTERS IS ONE WORD WHATEVER ITS VOWELS** (28 Dec 2026: a rep typed «مين واقع الدكاتره اللى ماخدتش فركونسى» and was told there was no answer; the list only knew «فريكونسي»). A question somebody typed and got nothing for goes word for word into `testWhatARepTypes` before it is fixed. Below `isAnswer` he says he has no answer and never guesses.
- 🔒 **HE NEVER SLOWS OR COVERS A PAGE** — nothing of his is asked for before the page has loaded and is idle, a failure of his leaves the page untouched, and he stands on top of a page's own bottom bar (`finoGround`), so Approve and Reject stay free on a phone. His OPEN box is a phone's whole screen, so while it is open he comes over that bar and the portal's "+" (`data-open`): both stood on it and hid words (28 Dec 2026). Below 1024px he stands beside the "+", never under it (`finoPlace`).
- 🔒 **WHAT A MEDICAL REP ASKS IS KEPT WITH THE ANSWER, FOR THE SUPER ADMIN'S PAGE ALONE** (owner, 28 Dec 2026: "make admin page for every question a rep asked and the answer he received"). `askFino` writes `fino_asked` after a real press (`POST /api/fino/answer`); the GET is how he reads ahead and how a seat is looked at, and keeps nothing. No other role's question is kept, a lost row never costs the answer, and `/admin/fino-questions` shows the kept answer, never a fresh one.
- 🔒 **THE OWNER TURNS HIM OFF AND ON FOR ONE MEDICAL REP** (28 Dec 2026: "a toggle per rep") — on `/admin/fino-questions`, kept in `fino_people.off_since`, asked in one place, `answerAsFino`. An off rep's doors answer 200 `{ off: true }` and never a refusal: every page asks once, and a refusal is filed with a picture of the rep's screen. View as Seat shows him gone too. Nobody is told.
- 🔒 **A REP WITH NO ANSWER IS SENT TO THE CEO, AND A HOLIDAY WAITS FOR HR** (owner, 28 Dec 2026) — the name comes from the directory (`CEO_HR_ID`), never from code, and only a medical rep is told; every holiday answer says whose date it is ("On Google Calendar") and that we must wait for HR's official announcement before taking it, on the day itself too.
- 🔴 **ON DEDUCTIONS HE SAYS ONLY WHAT IS PUBLISHED, PART BY PART** (owner, 28 Dec 2026: "always answer what is already published … you put me in a bad situation") — `getPublishedDeductions` (`src/lib/deductions/published.ts`): the first part once Part 1 is confirmed, a whole month from the PAYSLIP once the run is published, and every daily deduction already released. A part that is not out is named as not out, never "no deduction". The old answer read the month's ledger, which is empty until month end, and told a rep "no" two days after two deductions had been released to her.
- 🔒 **A DAY THE DEDUCTIONS MODULE LISTS AND HR HAS NOT DECIDED IS TOLD TO THE PERSON, AS UNDECIDED** (owner, 28 Dec 2026: "list them for her but tell her the hr hasn't decide yet") — never as a deduction and never with an amount. The module's six checks run once a morning (08:33, `/api/cron/deductions-found-days`, `daily-deductions/found-days.ts`, table `daily_deductions_found`); `openDays` takes out what is released, cleared, approved, won back or already paid, and the answer says up to which day the list goes. An empty list is never said as "nothing is waiting": the daily checks do not cover a district manager's empty days or a half day.
- 🔒 **WHAT CAUSES A DEDUCTION COMES FROM `src/lib/deductions/causes.ts`, WHICH ASKS THE CHECKS WHO THEY COVER** (owner, 28 Dec 2026: "train fino on deductions module and know what makes an employee deduction") — a new check, or a changed "who", is changed there; a person's hours come from the attendance page's own card (`readAttendancePolicy`). The field day review's own signals are never told: a flagged day is not the employee's business until HR puts a value on it.
- 🔴 **A CHANGED DRAWING GOES IN UNDER A NEW FILE NAME** — `public/fino/art` is kept by browsers for a year.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
