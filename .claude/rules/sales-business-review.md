---
paths:
  - "src/lib/business-review/**"
  - "src/components/business-review/**"
  - "app/**/business-review/**"
  - "src/lib/crm/company-visit-rows.ts"
  - "supabase/migrations/*phx_crm_visit_rows*"
  - "tests/*business-review*"
---

# Module memory — The Business Review — its pages, coverage notes and portal tallies

**Scope:** How the Business Review and its pack SHOW what the closing engine computes: the brick, customer and channel pages and the months they read, the coverage banner and its notes, the portal's district cards and earner tally against the header, and the names a review is headed by. What a number IS stays in `sales-closing`.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

🔴 **`sales-closing` KEEPS EVERY GLOB IT HAD, so a Business Review file loads the PAIR** — every money and golden rule (the closing is the only sales truth, the review reads the LIVE engine and not the published snapshot, unpublished sales appear nowhere) stays THERE and in AGENTS.md §4, and still arrives. These rules say how a review SHOWS a figure and which months it covers; none decides what a figure is.

### Moved out of `sales-closing` on 2026-12-04 — the pointer split (see scripts/module-memory/modules.mjs)

- 🔴 **THE PORTAL BUSINESS REVIEW SAYS HOW ITS DISTRICT ROWS RELATE TO THE HEADER — DISPLAY ONLY, NO FIGURE RE-SUMMED** (NSM audit, 2026-10-26). A district with no target ("Others (vacant)") is not listed, so the rows fell EGP 79,062 short of the header; `districtCardsRemainder` names the remainder under them. "Earners ≥ 90%" counts over the STAFFED areas with a target and says how many vacant areas were graded (`earnerTally`) — a vacant area never earns. The review's directory is nickname-first and tidies capitals (`reviewDisplayName`). Pinned by `tests/business-review-portal-tallies.test.ts`.
- 🔴 **THE REVIEW'S BRICK, CUSTOMER AND CHANNEL PAGES READ `concentrationPeriods`, NEVER `figureWindow?.periods`** (2026-10-29: a rep's pack printed 0.0% on every channel beside EGP 222,448 of sales). `figureWindow` is set ONLY for a partial window, so a complete window read no months and every viewer, managers included, got empty pages; the months held out as not uploaded are subtracted. A pack drops the channel page when the read is empty (`channels()` returns null) — never three zeros as a finding. A rep's review and pack are headed by `reviewRepName`, never the scope's HR-id fallback. Pinned by `tests/business-review-window-and-coverage.test.ts`, `tests/business-review-pack-model.test.ts`, `tests/business-review-person-names.test.ts`.
- 🔴 **THE REVIEW'S MARKETING, OUTSTATION, VISITS AND CUSTOMERS COVERAGE IS GRADED OVER THE FIGURE WINDOW, NEVER THE REQUESTED ONE** (2026-10-30: a Jul–Nov banner said "CRM visits is missing for Nov 2026" under a note that November was already held out). Spend and activity stop at the same month as the sales (ruling 2026-09-26), so a gap in a held-out month is one no figure answers; `buildCoverage` passes `activityWindow` to those four. Sales and targets keep the requested window — naming the months that have not landed is the sales note's job. The generated notes never repeat the label the banner prints before them, and agree in number. Pinned by block 13 of `tests/business-review-window-and-coverage.test.ts`.
- 🔴 **THE PORTAL REVIEW IS ONE BAND, ONE FILTER LINE AND ONE TABLE — NEVER A STACK OF CARDS AGAIN** (owner, 2026-12-25: "the page must be destroyed rebuilt from scratch"). `review-hero` answers first (achievement, sold of target, the months, five counts that open the lists they count); `review-bar` is one GET form, so no control undoes another; `team-board` opens districts, then areas, then months and products, every list whole and Achievement, Band and Payout apart; `product-board`, `field-board` and the sales sources are the other tabs. The rep's page wears the same parts and stays blind. The admin page is NOT part of it. Pinned by `tests/business-review-scope-filter.test.ts` and `tests/business-review-rep-frontend.test.ts`.
- 🔴 **FOUR FIGURES THE OLD PAGE GOT WRONG, AND WHAT EACH ONE SAYS NOW** (2026-12-25). (1) The three sales channels add up to the sales that CARRY A CUSTOMER, never to the area's sales: the closing spreads store sales across a city at area level only, so the page and the pack state both figures. (2) A narrowed page adds its products up from the areas shown; the line's own product table is handed over only while the whole line is on the page (`wholeLine`). (3) A month whose visits name nobody prints a dash, never 0: a campaign visit names no customer (`namedCustomers`); a manager's months hold the customers of the rides he led, as his total does. (4) A district whose areas changed hands inside the window says that its areas do not add up to it. Pinned by `tests/business-review-portal-tallies.test.ts`.
- 🔴 **THE REVIEW READS ITS VISITS A MONTH A REQUEST, FROM `phx_crm_visit_rows`, AND KEEPS NOTHING** (25 Dec 2026, "Fix Business Review"). The door's day-by-day read took 155 requests and 12 to 14 s of a 15 to 20 s page for July to November; `readCompanyVisitRows` (`src/lib/crm/company-visit-rows.ts`) asks one function per month, three at once, about 6 s for the whole page in tests. The function hands over the view's own rows and decides nothing: the collapse, AM · PM · Pharmacies and every count stay in `sources/visits.ts`. 🔴 It carries DEPARTED agents on purpose (a past month keeps its visits), so nothing that scores, judges or pays anybody may read it. A month that fails throws, and the review then says it has no visits, never a month short. The door's read stays only as the PGRST202 fallback. Pinned by `tests/business-review-visit-rows.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
