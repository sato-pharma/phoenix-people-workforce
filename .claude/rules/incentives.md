---
paths:
  - "src/lib/incentives/**"
  - "app/**/incentive/**"
  - "tests/*incentive*"
---

# Module memory — Incentives and targets payout

**Scope:** The 2026 incentive scheme, achievement-to-payout, semester targets, the portal Incentive tab.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### Owner rules (moved from AGENTS.md §4)

- Marketing Manager is hidden from the portal Incentive tab; GPM still sees it.
- **INCENTIVE IS A LOCKABLE MODULE OF ITS OWN — PERMISSION KEY `incentive`, NEVER `employee_profile`** (owner, 2026-10-16: "i want to be able to lock incentive module"). The tab and `/workspace/incentive` used to gate on Employee Profile, the one module that can never be locked, so Temporary Module Locks could not offer it. `incentive:read` is derived in `permissions.ts` for exactly the roles holding `employee_profile:read` (nobody gains or loses the tab), both pages assert it, and `module-catalog.ts` maps the portal registry row and the personal-workspace tab to it. Pinned by `tests/module-locks.test.ts`.
- **PEDIA'S SATO HALF PAYS ONLY WITH TOTAL ACHIEVEMENT AT 80% OR MORE, FROM SEMESTER 2 2026** (owner, 2026-11-08, on Dr Anwar's instruction: "semester 2 2026 line pedia only others as they are"). Under 80% total the Sato half is 0 however high Sato is; 80% exactly passes; the total half keeps its own 90% floor; reps and District Managers alike. Lives in `calculatePediaSplitIncentive` (`PEDIA_SATO_HALF_MIN_TOTAL_PERCENT`, `satoHalfWithheld`) — never in the locked `scheme-2026.ts`. On Jul–Sep 2026 it withheld the Sato half from two reps and one DM. Pinned by `tests/pedia-split-incentive.test.ts` section 10.
- 🔴 **THE INCENTIVE TAB SHOWS A FINISHED SEMESTER UNTIL THE END OF THE MONTH IT IS PAID IN: SEMESTER 1 THROUGH AUGUST, SEMESTER 2 THROUGH FEBRUARY OF THE NEXT YEAR** (owner, 23 Dec 2026: "the semester 1 incentive … is to be paid during August, and … the semester 2 incentive … in Feb the next year"). January and February show Semester 2 of the year before, March to August Semester 1, September to December Semester 2 (`resolveIncentiveSemesterKey` in `semester.ts`). Still the calendar, the same window for everybody, never a person's own latest month (his 13 Aug 2026 decision stands). Before it the tab moved on 1 January and 1 July, the last month's closing came after, and the final figure was never shown. Pinned by `tests/incentive-semester-window.test.ts`.
- **A MANAGER SCORED ON A LINE OR REGION (NSM, RM, DM) IS GRADED ON THE PUBLISHED CLOSING, NOT THE PORTAL PER-PERSON ROWS** (2026-10-26). The Incentive tab reads `loadPublishedClosingRowsForViewer` through `measureClosingSemesterAchievement`, so direct orders and vacant seats are in the total and it equals Monthly Closing. The NSM tab read 60.5% / Sato 49.4% against a closing of 55.8% / 41.1% for Pedia, Jul-Sep 2026. A rep (self bound) keeps the portal rows. Pinned by `tests/nsm-incentive-closing.test.ts`.
- **THE PEDIA TAB'S WRITTEN POLICY AND WORKED EXAMPLES ARE COMPUTED BY `calculatePediaSplitIncentive`, NEVER TYPED** (owner, 2026-11-12: "write the Pedia incentive policy with examples"). `src/lib/incentives/pedia-policy-examples.ts` holds the clauses and eight examples on a fixed EGP 10,000 basic (never the viewer's own salary); the card is `pedia-incentive-policy-examples.tsx`. A rule change moves the examples by itself, and `tests/pedia-policy-examples.test.ts` goes red so they are re-read.
- 🔴 **THE INCENTIVE FIGURE A PERSON'S OWN TAB SHOWS IS STORED THE FIRST TIME, AND AGAIN ONLY WHEN IT CHANGES** (owner, 14 Nov 2026, audit REC-066: "when first shown"). `recordShownIncentive` (`shown-figures-store.ts`) runs on `/employee-portals/incentive` and `/workspace/incentive` only, never on Employee 360 (a manager looking is not the person being shown), and never for a test account, a seat view or a preview session. One row per person and figure fingerprint in `incentive_shown_figures`; the figure columns are never rewritten, only `last_shown_at`. It reads the tab's own payload (`shownIncentiveFigure`) and never recalculates; nothing pays from it. The Super Admin alone reads it back, under the Incentive card on Employee 360. A rep's own figure reads the closing engine's rows, published months only (F-PAY-008, checked the same day). Account: `docs/incentive-shown-figures.md`. Pinned by `tests/incentive-shown-figures.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (6):** `.claude/module-notes/incentives.md` — open it before acting on anything this module's notes may cover.
