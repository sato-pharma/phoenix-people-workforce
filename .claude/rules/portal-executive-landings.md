---
paths:
  - "src/lib/ceo/command-center.ts"
  - "src/lib/admin/system-overview.ts"
  - "src/lib/platform/metrics.ts"
  - "src/components/admin/ceo-phase-b.tsx"
  - "app/(admin)/admin/page.tsx"
  - "src/components/admin/system-admin-overview.tsx"
  - "src/components/admin/command-center/**"
  - "src/lib/admin/command-center-board.ts"
  - "src/lib/admin/seat-wings.ts"
  - "src/lib/outstation/destination-geocode.ts"
  - "tests/admin-landing-slim-reads*"
---

# Module memory — What the Super Admin's and the CEO's overviews read

**Scope:** The reads behind /admin (the System Administrator Overview) and the CEO command centre: the platform sections they ask for, the order of their two bands, and the expense map behind them.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **/ADMIN AND THE CEO OVERVIEW READ ONLY THE PLATFORM SECTIONS THEY SHOW — `CEO_PLATFORM_SECTIONS`, AND THEIR TWO BANDS STAY IN ORDER** (18 Dec 2026, "Find the /admin delay"). `getPlatformMetrics(access, { sections })` reads only those (workforce, payroll, attendance); leave alone rebuilt the whole leave report, 4.3 s, for nothing on screen. Top band 8.7–14 s → 5.7 s on production. Sales is off the list too: its one figure here, the Sales linkage bar, built the whole sales dashboard (3.2–4.1 s) and now comes from the published closing (rule below). A new figure from another section joins the list in the same PR. Starting the second band beside the first was measured and refused: whole page −6 s, but the top band +3 s and a probation card ran out its 8 s budget. The expense map never geocodes a Meeting/Other label (`isNonTravelDestinationLabel`). Pinned by `tests/admin-landing-slim-reads.test.ts`.
- 🔴 **THE SALES LINKAGE BAR JUDGES EACH DISTRICT MANAGER BY HIS OWN MONTHS — `PublishedClosingSales.managerLinkageRate`, `managerLinkageByMonth`** (18 Dec 2026, "Fix the linkage bar"). Read from the rows the published closing already loads, over the directory WITH leavers: a district manager of that line passes when he was still employed on the last day of every month naming him. His hire date is never read: today's holder inherits the seat's history (arm 1). Against today's staff list it read 18 of 23, all five misses resigned managers named only for their own months; it reads 23 of 23. Pinned by `tests/ceo-published-closing-sales.test.ts`.
- 🔴 **/ADMIN IS A PAGE OF ITS OWN SINCE 24 DEC 2026: WHAT WAITS FOR HIM FIRST, THEN THE THREE LINES DRAWN AS THE PHOENIX, ONE FEATHER A SEAT, WITH HEAD OFFICE NEVER IN THE BIRD** (owner: "i donot like this orange block or the The company"; of the bird, "perfect but remove from it the head office ... we are now talking about closing. You can show it at the top right"). Each line is one row of the wings, its reps, and one fan of the tail, its managers; open seats are the bare tips. No colour block behind "Waiting for you", no scoreboard in the banner. The feathers come from the staff directory and `listUnoccupiedWorkforceSeats`, so with the seats beside them they add up to "Total structure": rules in `src/lib/admin/command-center-board.ts`, placing in `seat-wings.ts`. The closing stands as two sides, **Sato products and outsource products** (owner, same day: "separate in the dashboard the outsource products and the Sato products"): whose a product is comes from the product master's `source` through `productOwnerOf` (`src/lib/sales/product-owner.ts`; Sato is Sato, Marcyrl and Lacto are outsource), never from the line, because Pedia sells both; a source that names neither is written under the two and put on no side; on every feather gold is Sato and red is outsource. **100% is one height on every feather, and a region is read only inside its own line** (owner, same evening: "100% means 100%"): the lines cut the country differently, so `regionsByLine` is never added across lines (added together, November's Upper Egypt 1 read 130% while its one targeted line stood at 58%), and a region where the line has no target stands beside the others with an empty dashed feather, its sales and "no target", never a percentage and never left out (owner, 24 Dec 2026, of Pedia's Cairo and Upper Egypt: "there are missing regions"); only the Others bucket is a line of words. A read that failed is named, never a zero. The CEO, SFE and Finance boards keep their own band and page. Pinned by `tests/admin-command-center-board.test.ts`.
- 🔴 **THE ATTENDANCE TREND READS PUNCHES, NEVER THE CRM — `getFingerprintDayStatuses`, WHICH CARRIES NO MONEY** (25 Dec 2026, "fix the slow admin home page"). `getAttendanceAnalytics` used the whole fingerprint report, which reads every visit of every medical rep in its eight weeks (30,500 rows, 1,000 at a time, one after another) to cancel deductions and name a day. The page shows neither, and waited 16 s of 24 for them. The light reader hands back the person, day, status and late minutes alone: identical on production for all 461 days of November and December, 10 of which the CRM excuses. A screen or export that shows a deduction or the day's explanation keeps `getFingerprintAttendanceReport`. The three HR landing pages follow the same rule: their own-record card takes `getFingerprintDayCounts` (recorded days and approved exceptions, no row), never `getEmployeeAttendanceData`, whose CRM read is every rep's visits of the month (about 4.5 s; identical for all 35 person-months of November and December). Pinned by `tests/admin-landing-slim-reads.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
