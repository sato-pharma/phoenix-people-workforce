---
paths:
  - "src/lib/sales/normalizer/{distributor-templates,epda-combined,multi-file,profiles,detect-distributor,distributor-profile-store,header-normalize}.ts"
  - "src/lib/sales/recognize.ts"
  - "src/components/sales/normalizer-workspace.tsx"
  - "tests/normalizer-*"
---

# Module memory — Source of Sales — the Source Normalizer's distributor templates

**Scope:** Which layout a distributor's sheet is read as on the Source Normalizer: the template picker, a second template for one distributor, older layouts read as the same fields, several sheets in one selection, and a one-sheet book split across two distributors.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **EPDA BULK 2 AND EPDA PHARMACIES 2 ARE ONLY A CHOICE ON A SCREEN — THE SALES FILE UNDER EPDA-BULK AND EPDA-PHARMACIES WHICHEVER TEMPLATE IS PICKED** (owner, 2026-11-04). The sheet's own columns choose the layout (`profileForWorkbook`), so `EP-BK` and `EP-PHS` read old and new alike; `EP-BK-2` and `EP-PHS-2` are never stored and never in `RAW_DISTRIBUTOR_PROFILES`, whose list is keyed by code and would replace the old template. The new layout's columns are the same as the separate source `EP` ("epda"), so nothing in the file tells them apart and detection ties on purpose. `SalesOrReturnBonus` is a count beside paid units, never in `bonusColumns`. Pinned by `tests/normalizer-epda-second-template.test.ts`.
- 🔴 **EPDA'S ONE-SHEET BOOK (`EP-ALL`, Nov 2026 demo) IS ONLY A CHOICE ON THE SOURCE NORMALIZER — EACH ROW FILES UNDER EPDA-BULK OR EPDA-PHARMACIES BY EPDA'S OWN RULE** (owner, 2026-12-02): `customer_type` "جملة" or `who_me` 1 is bulk, everything else pharmacies — the sheet's own unheaded column M formula. `EP-ALL` is never stored and never a profile; `splitEpdaCombinedSheet` (`normalizer/epda-combined.ts`) refuses a sheet without both columns, naming them. Never split automatically: the July–September separate books also carry `customer_type`. Pinned by `tests/normalizer-epda-combined.test.ts`.
- 🔴 **THE SOURCE NORMALIZER TAKES SEVERAL SHEETS OF ONE DISTRIBUTOR TOO** (owner, 2026-10-26: "also in normalizer make me bulk upload"). Every Normalizer route reads `formFiles(form)` and `recognizeWorkbookFiles` (`normalizer/multi-file.ts`): parts of the same distributor and month are MERGED into one part — mapped once, imported as ONE batch (`period: part.period`) — and different months stay one part each; one sheet answers exactly as before. The same sheet twice is refused, a sheet that cannot be read refuses the selection naming its file, every "Row n" goes through `labelRowText`, and the coded sheet's Needs mapping tab gains a File column. Pinned by `tests/normalizer-multi-file.test.ts`.
- 🔴 **EGD'S OLDER LAYOUTS READ AS THE SAME FIELDS, AND A SHEET WITH NO DATE GOES IN ONLY UNDER A PICKED MONTH** (owner, 2026-10-26, "Teach the old layouts"). The EG profile carries today's name first, then the older ones: `net qty`/`Sales` for QTY_INVOICE, `VALUE` for TOTAL_VALUE_INVOICE, `DATE_TRANS` for INVOICE_DATE, `DISTRICT_NAME` for MRKZ_N — measured on his 13 workbooks, no sheet carries two names for one field. A summary sheet with no date column is refused for its Date alone (the refusal says where to pick the month); with "Month of a sheet with no date" picked on the Normalizer, every row is filed under that month (`undatedPeriod`). A sheet that carries a date NEVER takes the picked month (`sheetCarriesDate`), and two date-less sheets in one selection are refused (`several_undated_sheets`) — one month stands in for one sheet. Value is `recompute`, so a summary with no value column loses nothing. Pinned by `tests/normalizer-egd-old-layouts.test.ts`.
- 🔴 **EGD BRANCH (EG-BR) READS THE NET UNITS: `net qty` FIRST, GROSS `QTY` ONLY FROM A SHEET WITHOUT IT** (owner, 2026-12-11: "Net qty"). Its export carries both; returns live only in `net qty` (November 2026: 1 of 63 rows differ). Value stays `recompute`, so it is net units times the price. Pinned by `egdBranchReadsNetUnits` in `tests/normalizer-egd-old-layouts.test.ts`.
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
