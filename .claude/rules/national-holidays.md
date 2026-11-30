---
paths:
  - "src/lib/vacation/{national-holidays,holiday-override-store,holiday-confirmation,company-holidays,employee-holiday-list}.ts"
  - "src/lib/attendance/holiday-overrides.ts"
  - "src/lib/crm/call-rate-holidays.ts"
  - "src/lib/phoenix-crm/server/plan-holidays.ts"
  - "src/components/attendance/holiday-calendar-manager.tsx"
  - "app/**/{holiday-calendar,national-holidays,holiday-confirmation}/**"
  - "tests/{attendance-holiday-overrides,company-holidays,holiday-calendar-cold-read,holiday-calendar-outage-gates,holiday-substitute-day-off,national-holidays-observance-filter}*"
---

# Module memory — National holidays — the Google source, the confirmed dates and the readers that share them

**Scope:** Egypt's national holidays as every calendar, plan, attendance and KPI surface reads them: the Google calendar source and its cache, the company holidays, the System Admin's confirmed observed dates (attendance_holiday_overrides) and the T-3-day confirmation, the holiday calendar screen, and the call rate's and plans' holiday readers.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Split out of `time-off` on 30 Nov 2026, when its injected pointer stood at 3,997 of the 4,000 bytes
`tests/module-memory.test.ts` holds. **`time-off` keeps every glob it had**, so a holiday file loads BOTH files.

- 🔴 **ONE MONTH'S CONFIRMED HOLIDAYS ASKED AT ONCE ARE ONE READ, AND A SAVE NEVER LETS A READ FROM BEFORE IT INTO THE CACHE** (30 Nov 2026, "speed up the field KPIs card on the portal home"). A rep's KPI tile asks `getConfirmedNationalHolidays` for the same month three times at once. `loadAllHolidayOverrides` (`holiday-override-store.ts`) hands every caller the read already on its way. `invalidateHolidayOverrideCache` bumps a generation and drops that read, so an ask after a save sends its own; a read that lands after a save answers its callers and keeps nothing. Pinned by `tests/portal-home-card-reads.test.ts`.
- 🔴 **A CALENDAR ID CUT AT AN UNQUOTED `#` IS PUT BACK, AND A CALENDAR GOOGLE ANSWERS 404 IS NOT ASKED AGAIN FOR TEN MINUTES** (30 Nov 2026, "fix the Google holiday calendar that fails on cold reads"). Every env-file reader cuts `GOOGLE_HOLIDAY_CALENDAR_ID_EG=en.eg#holiday@…` at the `#`, so local dev asked Google for `en.eg`: a 404 feed and a 404 API on every cold month before the built-in id answered. `configuredHolidayCalendarId` rebuilds a cut id; `googleHolidayCalendarMissing` keeps only a 404, never a timeout, 5xx or 429. `en.egyptian` is gone (feed 500, API 404). Pinned by `tests/holiday-calendar-cold-read.test.ts`.
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
