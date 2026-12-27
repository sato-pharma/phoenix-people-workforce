---
paths:
  - "src/lib/fino/**"
  - "src/components/fino/**"
  - "app/api/fino/**"
  - "public/fino/**"
  - "docs/fino.md"
  - "tests/fino*"
  - "supabase/migrations/*_fino*"
---

# Module memory — Fino — the phoenix who answers from the person's own data

**Scope:** Fino at the foot of the screen: where he stands and how he is carried, what he says, the questions he answers and the gate of each, the morning news, the birthday, the stars, and the three tables he keeps.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Account: `docs/fino.md`. His words, 27 Dec 2026: *"I don't want to pay, but I want it done right"*, *"he knows the data of this account only"*.

- 🥇 **HE ANSWERS FROM THE PAGE'S OWN FUNCTION, AS THE SIGNED-IN PERSON, WITH NO AI AND NO RULE OF HIS OWN** (`src/lib/fino/service.ts`, `SOURCES`). A new question names its page, asks that page's gate in `may` (the page's own role list, not only its key) and calls that page's loader; `mayAsk` adds the seat fences, is asked again before every answer, and filters the kept news lines.
- 🔴 **A FIGURE THAT COULD NOT BE READ IS SAID IN WORDS, NEVER A ZERO AND NEVER AN "ALL QUIET"** — "nothing is waiting" is said only when every queue answered (`countAwaitingMyActionItems` with `strict`), nobody is named while a source of the absence calendar is missing, and the news names each page it could not read; if none answered, the day is not kept and the next opening asks again.
- 🔴 **NO SALARY FIGURE IS EVER WRITTEN IN HIS BOX** — the payslip answer opens the page, and a deduction names the reason and the day, never the amount. Somebody may be standing beside the person.
- 🔒 **HE IS ALWAYS ON THE GROUND: LET GO IN THE AIR HE FALLS, AND HE GETS UP UPSET** (owner: *"he never stays hanging in the air; even if I throw him up he falls"*). Carried by mouse or finger; only left and right are kept (`src/lib/fino/place.ts`, `fino.place.v1`). Never bring back a spot in the air, and never make him laugh when he hits the ground.
- 🔒 **HE CALLS EVERYBODY BY THEIR FIRST NAME WITH "DR", AND SPEAKS TO A WOMAN AS A WOMAN** (`callText`; `{male|female}` in every Arabic line).
- 🔒 **HE IS ON FOR THE OWNER FIRST; A SEAT JOINS WHEN ITS QUESTIONS ARE BUILT AND THE OWNER NAMES IT** — `finoIsOnFor`, asked by the frame and by every door. Never on View as Seat or a test account.
- 🔒 **HE NEVER SLOWS OR COVERS A PAGE** — nothing of his is asked for before the page has loaded and is idle, a failure of his leaves the page untouched, and he stands on top of a page's own bottom bar (`finoGround`), so Approve and Reject stay free on a phone.
- 🔴 **A CHANGED DRAWING GOES IN UNDER A NEW FILE NAME** — `public/fino/art` is kept by browsers for a year.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
