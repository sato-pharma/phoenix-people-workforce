---
name: milestone-cards-are-made-from-the-code-one-at-a-time
description: "Make the milestone cards due today" - the recipe, from src/lib/milestones on production, cards and one joined PDF, then each print recorded so the reminder stops. Done once, 15 Dec 2026.
metadata:
  type: reference
---

Omar asked "make the two milestone cards due today" on 15 Dec 2026. Claude made them from the code; no screen was opened.

1. `listMilestonesDue({ from: today, to: today })` (`src/lib/milestones/service.ts`, `todayInCairo()` from `periods.ts`) - who, which spec, and `printed`.
2. `buildMilestoneCardInput({ hrId, spec })`, with `citation` only when the sentence needs a correction (the missing article in "marks a first birthday" is fixed in the same PR).
3. `renderMilestoneCard(input, "trim")` for the PDF and `renderMilestoneCardImage(input, "trim")` for the picture (`render.ts`) - one card per call. Both render on this laptop with its own Chrome.
4. One file with several cards: `renderMilestoneCardsPdf(inputs, "trim")`. Its blank page between cards was fixed in PR 1187, live 15 Dec 2026 16:55 Cairo, and measured on the live server: 2 cards, 2 pages.
5. `recordMilestonePrint(buildMilestonePrintRow({...}))` (`ledger.ts`), once per card really made, format `pdf`, actor = his own login row. Without this row the card stays on the due list and the reminder repeats. Skip a person already `printed`.
6. Read `listMilestonesDue` again: every row must say `printed: true`.

**How to apply:** look at each picture at full size before sending. A missing staff photo gives initials, which is the design, but say so and offer to remake the card with a photo. Files went to `F:\Phoenix Workforce\Milestone Cards\<date>` - add only, never delete.

Related: [[when-he-says-do-it-claude-does-it-from-the-code]]

To read a card's sentence on production without recording a print: `POST /api/milestones/card` with `format: "html"`. `/api/milestones/batch` always records one print per card.
