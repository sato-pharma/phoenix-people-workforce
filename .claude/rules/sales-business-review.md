---
paths:
  - "src/lib/business-review/**"
  - "src/components/business-review/**"
  - "app/**/business-review/**"
  - "tests/*business-review*"
---

# Module memory — The Business Review — its pages, coverage notes and portal tallies

**Scope:** How the Business Review and its pack SHOW what the closing engine computes: the brick, customer and channel pages and the months they read, the coverage banner and its notes, the portal's district cards and earner tally against the header, and the names a review is headed by. What a number IS stays in `sales-closing`.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

🔴 **`sales-closing` KEEPS EVERY GLOB IT HAD, so a Business Review file loads the PAIR** — every money and golden rule (the closing is the only sales truth, the review reads the LIVE engine and not the published snapshot, unpublished sales appear nowhere) stays THERE and in AGENTS.md §4, and still arrives. These rules say how a review SHOWS a figure and which months it covers; none decides what a figure is.

### Moved out of `sales-closing` on 2026-12-04 — the pointer split (see scripts/module-memory/modules.mjs)

- 🔴 **THE PORTAL BUSINESS REVIEW SAYS HOW ITS CARDS RELATE TO THE HEADER — DISPLAY ONLY, NO FIGURE RE-SUMMED** (NSM audit, 2026-10-26). A district with no target ("Others (vacant)") draws no card, so the cards fell EGP 79,062 short of the header; `districtCardsRemainder` names the remainder under the cards. "Earners ≥ 90%" counts over the STAFFED areas with a target and says how many vacant areas were graded (`earnerTally`) — a vacant area never earns. The review's directory is nickname-first and tidies capitals (`reviewDisplayName`). Pinned by `tests/business-review-portal-tallies.test.ts`.
- 🔴 **THE REVIEW'S BRICK, CUSTOMER AND CHANNEL PAGES READ `concentrationPeriods`, NEVER `figureWindow?.periods`** (2026-10-29: a rep's pack printed 0.0% on every channel beside EGP 222,448 of sales). `figureWindow` is set ONLY for a partial window, so a complete window read no months and every viewer, managers included, got empty pages; the months held out as not uploaded are subtracted. A pack drops the channel page when the read is empty (`channels()` returns null) — never three zeros as a finding. A rep's review and pack are headed by `reviewRepName`, never the scope's HR-id fallback. Pinned by `tests/business-review-window-and-coverage.test.ts`, `tests/business-review-pack-model.test.ts`, `tests/business-review-person-names.test.ts`.
- 🔴 **THE REVIEW'S MARKETING, OUTSTATION, VISITS AND CUSTOMERS COVERAGE IS GRADED OVER THE FIGURE WINDOW, NEVER THE REQUESTED ONE** (2026-10-30: a Jul–Nov banner said "CRM visits is missing for Nov 2026" under a note that November was already held out). Spend and activity stop at the same month as the sales (ruling 2026-09-26), so a gap in a held-out month is one no figure answers; `buildCoverage` passes `activityWindow` to those four. Sales and targets keep the requested window — naming the months that have not landed is the sales note's job. The generated notes never repeat the label the banner prints before them, and agree in number. Pinned by block 13 of `tests/business-review-window-and-coverage.test.ts`.
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
