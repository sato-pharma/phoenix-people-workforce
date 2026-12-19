---
paths:
  - "src/components/place-review-deck/**"
  - "src/lib/place-review-deck/**"
  - "src/components/crm-integrity/integrity-review-slide.tsx"
  - "src/components/ui/photo-rotation.ts"
  - "tests/{place-review-deck,photo-rotation}*"
---

# Module memory — Phoenix CRM — Place checks' Review one by one and the photo's quarter turn

**Scope:** The full-screen Review one by one on Place checks: the board's own controls on a slide, what it counts as held, what it opens on, and the quarter turn every Place checks photograph takes as a view.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### Moved out of `phoenix-crm-place-checks` on 2026-12-19 (Review one by one and the photo's turn — the file split, see scripts/module-memory/modules.mjs)

- 🔒 **EVERY PHOTOGRAPH ON PLACE CHECKS TURNS A QUARTER AT A TIME — A VIEW, NEVER AN EDIT, AND ONLY ON PLACE CHECKS** (owner, 2026-10-17: *"make me able to rotate the picture of validation in place checks bec some timetables are rotated"*). `photo-rotation.ts` holds the turn and swaps the frame's sides at 90° and 270°, so a turned photo still fits; ↺ ↻ sit on the photo and in the full-screen view. The stored photograph is never changed. 🔴 **Only Place checks and the expense-approval photos and tickets (`trip-attachments.tsx`, `trip-evidence-photos.tsx` — HR and admin screens only; owner, 2026-11-07, claim 338's sideways Ticket 2) pass `rotatable`**, so the rep's screens are exactly as they were. Pinned by `tests/photo-rotation.test.ts`.
- 🔒 **"REVIEW ONE BY ONE" IS THE BOARD'S OWN CONTROLS ON A FULL-SCREEN SLIDE, NEVER A SECOND DECISION PATH** (owner, 2026-10-18: *"the picture in a very wide space … then press next … like sliding"*). Tabs Waiting · Not confirmed · Integrity cases · History · All, a Places / Polyclinics / Both switch, a polyclinic split into its building and each customer's timetable. Every control reports through `usePlaceCheckDone()`, never a bare `router.refresh()`; the tabs freeze when it opens; it slides on only when nothing on the slide waits; no key decides. The decider's alone (the Super Admin since 19 Nov 2026; `place-checks-with-deck.tsx` passes it only where `decides`): a render prop the board draws in `mode="company"` and imports as types only. Pinned by `tests/place-review-deck.test.ts`. Account: `docs/phoenix-crm-validation-feedback.md`, "The one-by-one review".
- 🔴 **THE REVIEW SAYS EVERYTHING HELD, NOT ONLY ITS FIRST TAB** (23 Nov 2026). Not readable is a tab of its own by his word (2026-10-19), so Waiting for you was smaller than the page's number and finishing it looked like finishing the work. `deckHeldSplit` (`src/lib/place-review-deck/slides.ts`) counts what is held as readable and unreadable under the Places / Polyclinics switch; the header says the whole number and how many stand in Not readable (`data-deck-held`), and the end of the first tab points at the second. Never merge the two tabs to make the numbers agree. On a phone only a place still waiting pins its decision bar (`pinOnPhone`). Pinned by `tests/place-review-deck.test.ts`.
- 🔴 **THE REVIEW OPENS ON THE PRESS, ON WHAT WAITS; A TAB BUILT FROM THE PLACES IN USE IS LISTED ONLY ONCE THEY ARE ALL IN** (owner, 23 Nov 2026: "Fix speed next"; it waited 3.1 s for rows its first tab never used). `deckTabNeedsEveryPlace`: Waiting for you and Integrity cases open at once; every other tab shows no count and says it is being read. What was held at opening keeps its slides and their order when the rest arrives (`deckSourcesOpenedThenWhole`, `deckRankerOpenedThenWhole`; the whole board is taken ONCE). Never list a tab from part of the board, never shut the review until every row is in. Pinned by `tests/place-review-deck.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
