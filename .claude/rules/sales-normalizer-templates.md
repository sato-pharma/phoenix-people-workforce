---
paths:
  - "src/lib/sales/normalizer/{distributor-templates,epda-combined,multi-file,profiles,detect-distributor,distributor-profile-store,header-normalize}.ts"
  - "src/lib/sales/recognize.ts"
  - "src/components/sales/normalizer-workspace.tsx"
  - "tests/normalizer-*"
---

# Module memory — Source of Sales — the Source Normalizer's distributor templates

**Scope:** Which layout a distributor's sheet is read as on the Source Normalizer: the template picker, a second template for one distributor, older layouts read as the same fields, several sheets in one selection, and a one-sheet book split across two distributors.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **EPDA BULK 2 AND EPDA PHARMACIES 2 ARE ONLY A CHOICE ON A SCREEN — THE SALES FILE UNDER EPDA-BULK AND EPDA-PHARMACIES WHICHEVER TEMPLATE IS PICKED** (owner, 2026-11-04). The sheet's own columns choose the layout (`profileForWorkbook`), so `EP-BK` and `EP-PHS` read old and new alike; `EP-BK-2` and `EP-PHS-2` are never stored and never in `RAW_DISTRIBUTOR_PROFILES`, whose list is keyed by code and would replace the old template. The new layout's columns are the same as the separate source `EP` ("epda"), so nothing in the file tells them apart and detection ties on purpose. `SalesOrReturnBonus` is a count beside paid units, never in `bonusColumns`. Pinned by `tests/normalizer-epda-second-template.test.ts`.
- 🔴 **EPDA'S ONE-SHEET BOOK (`EP-ALL`, Nov 2026 demo) IS ONLY A CHOICE ON THE SOURCE NORMALIZER — EACH ROW FILES UNDER EPDA-BULK OR EPDA-PHARMACIES BY EPDA'S OWN RULE** (owner, 2026-12-02): `customer_type` "جملة" or `who_me` 1 is bulk, everything else pharmacies — the sheet's own unheaded column M formula. `EP-ALL` is never stored and never a profile; `splitEpdaCombinedSheet` (`normalizer/epda-combined.ts`) refuses a sheet without both columns, naming them. Never split automatically: the July–September separate books also carry `customer_type`. Pinned by `tests/normalizer-epda-combined.test.ts`.
- 🔴 **THE SOURCE NORMALIZER TAKES SEVERAL SHEETS OF ONE DISTRIBUTOR TOO** (owner, 2026-10-26: "also in normalizer make me bulk upload"). Every Normalizer route reads `formFiles(form)` and `recognizeWorkbookFiles` (`normalizer/multi-file.ts`): parts of the same distributor and month are MERGED into one part — mapped once, imported as ONE batch (`period: part.period`) — and different months stay one part each; one sheet answers exactly as before. The same sheet twice is refused, a sheet that cannot be read refuses the selection naming its file, every "Row n" goes through `labelRowText`, and the coded sheet's Needs mapping tab gains a File column. Pinned by `tests/normalizer-multi-file.test.ts`.
- 🔴 **EGD'S OLDER LAYOUTS READ AS THE SAME FIELDS, AND A SHEET WITH NO DATE GOES IN ONLY UNDER A PICKED MONTH** (owner, 2026-10-26, "Teach the old layouts"). The EG profile carries today's name first, then the older ones: `net qty`/`Sales` for QTY_INVOICE, `VALUE` for TOTAL_VALUE_INVOICE, `DATE_TRANS` for INVOICE_DATE, `DISTRICT_NAME` for MRKZ_N — measured on his 13 workbooks, no sheet carries two names for one field. A summary sheet with no date column is refused for its Date alone (the refusal says where to pick the month); with "Month of a sheet with no date" picked on the Normalizer, every row is filed under that month (`undatedPeriod`). A sheet that carries a date NEVER takes the picked month (`sheetCarriesDate`), and two date-less sheets in one selection are refused (`several_undated_sheets`) — one month stands in for one sheet. Value is `recompute`, so a summary with no value column loses nothing. Pinned by `tests/normalizer-egd-old-layouts.test.ts`.
- 🔴 **EGD BRANCH (EG-BR) READS THE NET UNITS: `net qty` FIRST, GROSS `QTY` ONLY FROM A SHEET WITHOUT IT** (owner, 2026-12-11: "Net qty"). Its export carries both; returns live only in `net qty` (November 2026: 1 of 63 rows differ). Value stays `recompute`, so it is net units times the price. Pinned by `egdBranchReadsNetUnits` in `tests/normalizer-egd-old-layouts.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
