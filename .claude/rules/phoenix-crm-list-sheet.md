---
paths:
  - "src/lib/phoenix-crm/{list-template-rules,list-sheet-hours}.ts"
  - "src/lib/phoenix-crm/server/{list-template,list-template-workbook}.ts"
  - "src/components/phoenix-crm/list-template-workspace.tsx"
  - "app/**/phoenix-crm/list-template/**"
  - "tests/phoenix-crm-{list-template,list-sheet-hours}*"
---

# Module memory — Phoenix CRM — the SFE's list sheet: loading a whole list from a template

**Scope:** The list template SFE and the Super Admin download for one territory and upload filled: what a loaded customer carries and what he still needs at the door, the grade and potential in the sheet, and the sheet hours the loader reads.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### Moved out of `phoenix-crm-approvals` on 2026-12-19 (the list sheet — the file split, see scripts/module-memory/modules.mjs)

- 🔒 **SFE AND THE SUPER ADMIN LOAD A WHOLE LIST FROM A SHEET, AND A LOADED CUSTOMER IS STILL VALIDATED AT THE DOOR** (owner's ask, 2026-10-02). Download the template for one territory, the rep fills it, SFE uploads it (`/admin/phoenix-crm/list-template`). 🔴 **The PLACE is not a column and never will be** — a typed location is what the frozen-place rule forbids, so a loaded customer lands `pending` with `origin = 'new'` and the rep captures the photo and the GPS at his clinic; `validate` mode **`listed`** is how he reaches him (no iReports360 contact exists), and `rowActionFor` no longer demands one. The GRADE and the potential are the SFE's, in the sheet — a rep still never sets one — and `intake_where`/`intake_note` are a NOTE telling him which door, measured by nothing. The sheet names its own territory and an upload against another is refused; the List cell is canonicalised before `parseListType` sees it, or a lower-case pharmacy joins the doctors silently. The ordinary DM-then-SFE path is unchanged and stays the normal one. Account: `docs/agents-owner-rules.md`, "The SFE's list template". Pinned by `tests/phoenix-crm-list-template.test.ts`.
- 🔴 **SHEET HOURS TRAVEL AS `timings`, NOT `intake_timings`** — the key the loader reads, never the column's name (26 Nov 2026). `toPayload` sent `intake_timings`, the loader reads `v_row -> 'timings'`, so all 1,667 customers loaded from sheets between 6 Oct and 26 Nov landed with no hours and nothing said so (`hours_from_sheet` false on every load event). `tests/phoenix-crm-list-template.test.ts` now reads the payload's key and finds it in the live loader's new-customer loop. A customer still pending with no place IN USE takes his hours again from the "Already on the list" sheet, one whose place was rejected included (`20261222211439`), and hours equal to the stored ones are not written, counted or logged (`20261223211646`); only a row whose "Where they stand" says he is waiting is read back, never an archived namesake's, and it goes to the customer whose id the sheet printed in its hidden "Phoenix id" column, the name matching only a line typed in without one (`20261223225134`). The owner's desk loads go through `owner-ops.ts load-crm-list` (`docs/owner-operations-recipes.md`).
- 🔴 **A SHEET WITHOUT THE "Phoenix id" COLUMN IS REFUSED WHOLE, WITH THE OWNER'S MESSAGE ON THE SCREEN** (24 Dec 2026: "block him next time and show him this message"). Such a sheet was downloaded before 23 Dec 2026 and can give one of two waiting namesakes the other's hours. `importListTemplate` throws `TEMPLATE_OLD_SHEET_MESSAGE` before anything loads, for whoever uploads it; every download carries the column, an empty territory's included. The message quotes the hours cell's reading rules, so a change to those changes it too. Pinned by `tests/phoenix-crm-list-template.test.ts`.
- 🔴 **IN THE HOURS CELL A BARE DASH BETWEEN TWO DAYS IS A RUN ONLY FROM FIVE DAYS UP, SATURDAY FIRST — "Sat - Tue" IS A CLINIC OPEN ON TWO DAYS** (23 Dec 2026). Measured on production: 909 places open on exactly two days, and the runs are Sat to Thu, Sat to Wed and Sun to Thu. A word (to, till, through, الى, حتى, لغاية, لحد, ل) is always a run, and joins two hours too. An AM/PM borrowed from another sitting never reorders the sittings; a line break is only a space, and `dayByDay` tells a day to a line apart. "Except" and "Fri off" take a day out; "daily" beside a run is the run, and a day with its own hours keeps only those. What cannot be told is no hours at all, never a guess. `list-sheet-hours.ts`; `tests/phoenix-crm-list-sheet-hours.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
