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

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Split out of `time-off` on 30 Nov 2026, when its injected pointer stood at 3,997 of the 4,000 bytes
`tests/module-memory.test.ts` holds. **`time-off` keeps every glob it had**, so a holiday file loads BOTH files.

- 🔴 **ONE MONTH'S CONFIRMED HOLIDAYS ASKED AT ONCE ARE ONE READ, AND A SAVE NEVER LETS A READ FROM BEFORE IT INTO THE CACHE** (30 Nov 2026, "speed up the field KPIs card on the portal home"). A rep's KPI tile asks `getConfirmedNationalHolidays` for the same month three times at once. `loadAllHolidayOverrides` (`holiday-override-store.ts`) hands every caller the read already on its way. `invalidateHolidayOverrideCache` bumps a generation and drops that read, so an ask after a save sends its own; a read that lands after a save answers its callers and keeps nothing. Pinned by `tests/portal-home-card-reads.test.ts`.
- 🔴 **A CALENDAR ID CUT AT AN UNQUOTED `#` IS PUT BACK, AND A CALENDAR GOOGLE ANSWERS 404 IS NOT ASKED AGAIN FOR TEN MINUTES** (30 Nov 2026, "fix the Google holiday calendar that fails on cold reads"). Every env-file reader cuts `GOOGLE_HOLIDAY_CALENDAR_ID_EG=en.eg#holiday@…` at the `#`, so local dev asked Google for `en.eg`: a 404 feed and a 404 API on every cold month before the built-in id answered. `configuredHolidayCalendarId` rebuilds a cut id; `googleHolidayCalendarMissing` keeps only a 404, never a timeout, 5xx or 429. `en.egyptian` is gone (feed 500, API 404). Pinned by `tests/holiday-calendar-cold-read.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
