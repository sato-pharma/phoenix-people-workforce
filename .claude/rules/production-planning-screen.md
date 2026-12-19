---
paths:
  - "src/lib/production-planning/strings.ts"
  - "scripts/measure-production-planning-fit.mjs"
  - "tests/production-planning-{strings,premium-depth,fits-the-screen,fit-fixture}*"
  - "tests/fixtures/production-planning-fit.json"
---

# Module memory — Production Planner — the language toggle and the screen's fit

**Scope:** The English or Arabic toggle and what it reaches (names, the stored plan title), how the planner's fit is measured in both shells, and the shared depth tokens its surfaces wear.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

*Moved out of `production-planning` on 2026-12-19, word for word (the language toggle and the screen's fit — the file split, see scripts/module-memory/modules.mjs). "The reorder email" a rule here points to is in `.claude/rules/production-planning.md`.*

### From "The owner's decisions"

- 🔒 **THE MODULE IS EGYPTIAN ARABIC *AND* ENGLISH, AND THE READER CHOOSES WITH A TOGGLE** — "U WANT THE MODULE TO BE ENGLISH OR AARABIC AND I CHOSE BY SWITCHING A TOGGLE" (2026-10-06), which AMENDS his Arabic-only ruling: **Arabic stays the DEFAULT**, English is a FULL second catalogue (`PP_EN`, left-to-right, the app's own type), and the choice is remembered per BROWSER in `localStorage`, never in `prodplan_settings`. **Latin digits in both**, so `Intl` is asked for `en-EG` and never `ar-EG`. The Arabic stays genderless. Both catalogues are in `strings.ts`, read by the screen, the workbook (`?lang=` flips the sheet's `rightToLeft`) and the service's 18 validation messages alike. 🔴 **The two ALARM EMAILS are ENGLISH whichever way the toggle is set — reversed 2026-10-09, under "The reorder email" below.** Account — every half and the two things the toggle cannot reach: `docs/agents-owner-rules.md`, "The Production Planner is English OR Arabic".
- 🔴 **THE PORTAL SHELL IS UNREACHABLE FROM AN ADMIN ACCOUNT, SO "LOOK AT IT ON PRODUCTION" CANNOT ANSWER THE PORTAL QUESTION** — each twin redirects the other shell's viewer to its sibling, so one account sees exactly ONE surface for ever, and the owner is Super Admin. Production accepts no dev-auth headers. Measure it with `pnpm run ui:measure-production-planning-fit -- --fixture <file>` (`--capture` writes the real payload first; it holds prices, so it is never committed), which renders the real tab components inside each shell's own container chain. Measured 2026-10-06: **40 rows** — two shells × two display scales × BOTH languages — all clean, and the tightest box is the portal's at 1024px and scale 1: **636 layout px, columns 196/146/146/146**. Account: `docs/agents-owner-rules.md`, "The planner's fit is measured in a browser".
- 🔴 **A RECT IS VISUAL PX UNDER `phx-zoom-surface`, `clientWidth` IS LAYOUT PX — NEVER COMPARE THE TWO** — `.phx-zoom-surface { zoom: var(--phx-display-scale, 1) }` is on `<main>` in both shells, so `getBoundingClientRect()` returns the zoomed, VISUAL width while `clientWidth` returns the width the columns were actually laid out in. Mixing them reported a content box 20% narrower than its own table and made two correct measurements look like a contradiction. The zoom is also gated to `@media screen and (min-width: 1024px)`, so BELOW 1024px zoom 1 is the correct reading and asserting the chosen scale there asserts the opposite of the rule. Sweep BOTH scales: 1 is every user's default and the tight case; 0.8 is the owner's own session.
- 🔒 **THE MODULE'S SURFACES COMPOSE THE SHARED ADMIN DEPTH TOKENS — `adminPanelClassName`, `adminSoftPanelClassName`, `adminInsetPanelClassName`, never a local shadow** (the owner's premium-polish golden rule of 2026-09-08; this module was built after it and shipped with ZERO shadows anywhere, four sections reading as content lying on the page). Four constants carry it — `PANEL`, `TABLE`, `CARD`, `NOTICE` — the KPI tile adds a 3px accent bar on the panel ground and `SectionTitle` carries the page header's own rail, mirrored for Arabic. 🔴 **The indirection costs the fit test its sight**: it harvests class tokens from this file's own literals, so `${adminPanelClassName}` is one opaque token — `tests/production-planning-premium-depth.test.ts` reads the tokens' real values and refuses a radius inside them, because the pre-#3114 tokens carried `rounded-[18px]` ALONGSIDE the shadows and the portal zeroes no radius. Depth changes no box's size, which is what keeps the measured fit valid; the padding and layout classes are pinned beside it.

### The language toggle

- 🔴 **A COMMITTED PLAN'S STORED TITLE IS ARABIC WHOEVER SAVES IT — the toggle does NOT reach it** (owner, 2026-10-06, asked directly and answered *"pin the stored plan title as Arabic"*). It is a stored row that BOTH readers see later in the same Plans list, so a title following whoever saved it would mix two languages in one list — worse than one language consistently. `savePlan` therefore builds it from `PP` directly, and that is the one reader-visible string in the module allowed to: everything drawn on a screen still comes from the bundle. Never "fix" it onto the bundle, and never read it as a gap the strings guard missed. Pinned by `tests/production-planning-strings.test.ts`. Account: `docs/agents-owner-rules.md`, "The Production Planner is English OR Arabic".
- 🔒 **IN ENGLISH, NAMES ARE ENGLISH TOO — products, materials (active and inactive) and stores** (owner, 2026-10-08: *"If English … every single Arabic word"*). Every product, material and location stores BOTH names, so the screen, the workbook and the refusals read `S.name(item)` and never `.nameAr`; the download filename is ASCII from `productNameEn`. Pinned by `tests/production-planning-strings.test.ts` and `-workbook.test.ts`. Account: `docs/agents-owner-rules.md`, "The Production Planner is English OR Arabic".
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
