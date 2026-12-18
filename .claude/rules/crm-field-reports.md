---
paths:
  - "src/lib/{visits-list,younis}/**"
  - "src/components/{visits-list,younis}/**"
  - "app/**/{visits-list,younis}/**"
  - "tests/{visits-list,younis}*"
---

# Module memory — Field reports — the Visits Report and Younis

**Scope:** The manager's plain field sheets on Phoenix CRM's visits: the Visits Report (one person over a range) and Younis (one rep's month, every doctor against every day), on screen and as Excel.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Moved out of `crm` on 18 Dec 2026 so its injected pointer stays under the margin `tests/module-memory.test.ts` holds. Both sheets borrow Field Activity's scope (Younis adds Marketing and Training to its audience) and count Phoenix CRM's visits; the AM · PM · Pharmacies golden rule and the rest of `crm.md` still bind them.

- 🔒 **THE VISITS REPORT IS THE PLAIN LIST — ONE PERSON, A RANGE (UP TO 186 DAYS), AN OPTIONAL BRICK AND LIST, A TABLE AND THE SAME ROWS AS EXCEL** (owner, 6 Dec 2026: "New simple module", after he could not export one rep's Kom Hamada visits in a meeting with the NSM). `/admin/visits-list` + `/employee-portals/visits-list`, `src/lib/visits-list/`. It BORROWS Field Activity's audience and scope (`resolveFieldActivityAccess` + `canOpenSubject`, rail flag `showFieldActivityTab`) — never the Medical Rep — and prints only the WORK half (no distance, flag or capture timing). AM · PM · Pharmacy stay three counts apart. Not `src/lib/visits-report/`, which is the old CRM sync module. Pinned by `tests/visits-list.test.ts`.
- 🔒 **YOUNIS IS ONE REP'S MONTH ON ONE SHEET — EVERY VALIDATED DOCTOR AGAINST EVERY DAY, THE VISITS, THE GRADE, THE DAYS BETWEEN AND A NOTE, AM AND PM APART, NEVER A PHARMACY** (owner, 18 Dec 2026, from the old CRM's "mr list freq. & coverage" sheet: "call the module Younis"). `/admin/younis` + `/employee-portals/younis`, export `/api/admin/younis/export`, `src/lib/younis/`. It counts through the reports' own reader (`listedCustomers` + `visitDaysByCustomer` in `phoenix-crm/server/reports.ts`) and the grade's `gradeTarget`, so a doctor's number equals the Frequency tab's; two visits on one day are two. A repeat inside 7 days is marked; the note reuses the tracking sheet's `spacingNote`, measured to TODAY on a running month. Its own audience, `YOUNIS_ROLES` (`resolveYounisAccess`, rail flag `showYounisTab`): Field Activity's eight plus the Marketing and Training Managers (owner, 18 Dec 2026: "show younis to marketing, training, sfe, admin, ceo, dms, rms, nsms") — never widen Field Activity to give it them. Field Activity's scope (`canOpenSubject`), never the Medical Rep, never the viewer's own rep seat. Pinned by `tests/younis.test.ts`.
- 🔒 **YOUNIS LEADS WITH SIX KEY CARDS SIDE BY SIDE — PM AND AM COVERAGE, FREQUENCY AND CALL RATE — ON SCREEN AND ON ONE ROW ABOVE THE SHEET'S FROZEN HEADER; THE CALL RATE IS THE KPIs BOARD'S OWN FIGURE, NEVER RECOMPUTED** (owner, 18 Dec 2026: "the coverage of the AM and the PM, and the frequency percentage, and the call rate in key cards aside each others"). `younisKeyCards` in `src/lib/younis/rules.ts`; `loadYounisCallRate` reads `getKpisBoard` with the rep's own seat, so the card equals the KPIs page. The rest of the figures and the key stay UNDER the table — the frozen head is only masthead, cards and header ("this part is taking a very big place … small laptops").
- 🔒 **YOUNIS COLOURS ONLY WHAT A MANAGER ACTS ON, FROM ONE SIGNAL SHARED BY SHEET AND PAGE** (owner, 18 Dec 2026: "use colors and highlights … to get my eye go down on what it should go on"). `younisRowSignal`: red Not visited, amber Above or Below once CLOSED, green Exact (the KPIs board's words — owner, 18 Dec 2026: "we call it frequency and we call it exact and above and below"), each with a bar down the name; a running month's "so far" stays plain ink — never colour it, or everything is amber and nothing points. `younisWhereToLook` is the frozen row 2 / the line under the cards. A visit back inside a week is amber on its day; a lived field day with no visit is a red 0 in the foot.
- 🔴 **A YOUNIS TICK POPS UP ITS VISIT — TIME, WHO WENT, PRODUCTS, THE REP'S COMMENT, OBJECTION, NEXT STEP — IN ONE BOX, OPENED BY A CLICK (AN INPUT MESSAGE); A HOVER NOTE ONLY ON A DAY TOO LONG FOR IT; A DOUBLE IS INDIGO, A CHAIN TEAL; DOCTORS AND VISITS ONLY** (owner, 18 Dec 2026 — never add leave, meetings or the rep's calendar; "the excel note is doubled"). The details ride on the counting read; never give a tick that fits both boxes, because Excel opens the two at once. Account and Excel's limits: `docs/younis.md`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
