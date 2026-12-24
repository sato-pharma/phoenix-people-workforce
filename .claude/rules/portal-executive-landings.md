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
- 🔴 **/ADMIN IS A PAGE OF ITS OWN SINCE 24 DEC 2026: WHAT WAITS FOR HIM FIRST, THEN THE COMPANY DRAWN AS THE PHOENIX, ONE FEATHER A SEAT** (owner: "show me a visibly new Command Center design", then "i donot like this orange block or the The company ... show me a godmode new design"). So no block of colour behind "Waiting for you" and no scoreboard in the banner, which is the plain `PhoenixIdentityStrip`. A line with reps is one row of the wings, every other seat the tail; filled seats start at the body and open ones are the bare tips. The feathers come from the staff directory and `listUnoccupiedWorkforceSeats`, the two reads behind "Total structure", so they add up to it: rules in `src/lib/admin/command-center-board.ts`, placing in `seat-wings.ts`. A read that failed is named, never a zero. The CEO, SFE and Finance boards keep their own band and page. Pinned by `tests/admin-command-center-board.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
