---
paths:
  - "src/lib/spotlight/**"
  - "src/components/spotlight/**"
  - "app/**/spotlight/**"
  - "tests/*spotlight*"
---

# Module memory — The Spotlight sheet — the rep's ranking sheet and its picker

**Scope:** The Spotlight sheet: its design and the fills it keeps, its Arabic mark, the month quick picks and which months it offers, and the box that hides every sales value.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **THE SPOTLIGHT SHEET KEEPS ITS FILLS — the crest band, the plinth and the stat band are owner-approved exemptions from the INK RULE**, decided 2026-09-12 after he was asked in writing. Do not "bring them into line" with `SATO-DIS-2026-01`, and do not re-raise it. The rank chip going from a tinted box to two rules was a separate, accepted change — it is not a precedent for the other three. `src/lib/spotlight/pdf.ts`.
- 🔴 **THE SPOTLIGHT SHEET’S ARABIC MARK IS A PLACEHOLDER THE OWNER IS REPLACING HIMSELF — leave it on the sheet until he sends the official asset.** `public/brand/sato-pharma-arabic-on-light.png` is AI-generated and hand-edited (four dots removed; `tests/phoenix-official-logo.test.ts` goes red if the recipe puts them back). It is KNOWN, it is DECIDED, and it is his to close: never remove it, never regenerate it, never ask again. When the real file arrives, swap it and re-pin that test.
- 🔴 **THE SPOTLIGHT QUICK PICKS END AT THE LATEST PUBLISHED MONTH, NEVER AT TODAY** — a closing is never released during the month it covers, so anchoring them on the newest *selectable* month made "This month" and "Last 2 months" guaranteed dead ends (measured 2026-10-03: the picker offered 2026-01 … 2026-10 while only 2026-07 and 2026-08 were published). `repSpotlightPresets` in `src/lib/spotlight/rep-period-presets.ts` is the one place that arithmetic lives, kept pure so a test can assert the ranges. **The From/To dropdowns still offer every month** — the owner's free-form range (2026-09-30); a hand-picked unpublished month is dropped and named in the amber banner.
- 🔒 **THE SPOTLIGHT'S "SHOW THE SALES VALUE" BOX HIDES EVERY EGP FIGURE, SALES AND TARGET, AND FORCES THE RANKING TO ACHIEVEMENT** (owner, 2026-11-04: "rank by achievement without showing the sales value"). A target printed beside a percentage gives the sales away, so the leaderboard drops its Sales column, the hero sheet drops its over/under-target caption and money cells, and the footnote and sentence stop saying "sales value". Only an explicit `showValue: false` hides (absent = shown, so every old caller keeps its sheet); `normaliseSelection` in `service.ts` forces `rankBy: "achievement"`; the rep's own sheet is untouched. Pinned by `runSpotlightHideValueTests` in `tests/spotlight-sheet-design.test.ts`.
- 🔴 **THE SPOTLIGHT OFFERS A MONTH FOR THE LINES THAT HAVE PUBLISHED IT, NOT ONLY WHEN ALL THREE HAVE** (owner, 2026-11-04: Anti-Infective published October, CNS and Pedia had not, and October was missing). Each line publishes on its own day, and the sheet filters rows to the ticked lines before adding anything up, so `loadSpotlight` gates on `spotlightLines(filters.lines)` and the picker table (`windowsByLineSet`, `src/lib/spotlight/line-windows.ts`) is keyed by the ticked set. No line ticked still means the three tracked lines, so the default sheet waits for all of them; an untracked line offers nothing. Never put the company-wide check back on the picker. Pinned by `tests/unpublished-sales-never-shown.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
