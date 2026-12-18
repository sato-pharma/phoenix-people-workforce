---
paths:
  - "src/lib/ceo/command-center.ts"
  - "src/lib/admin/system-overview.ts"
  - "src/lib/platform/metrics.ts"
  - "src/components/admin/ceo-phase-b.tsx"
  - "app/(admin)/admin/page.tsx"
  - "src/lib/outstation/destination-geocode.ts"
  - "tests/admin-landing-slim-reads*"
---

# Module memory — What the Super Admin's and the CEO's overviews read

**Scope:** The reads behind /admin (the System Administrator Overview) and the CEO command centre: the platform sections they ask for, the order of their two bands, and the expense map behind them.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **/ADMIN AND THE CEO OVERVIEW READ ONLY THE PLATFORM SECTIONS THEY SHOW — `CEO_PLATFORM_SECTIONS`, AND THEIR TWO BANDS STAY IN ORDER** (18 Dec 2026, "Find the /admin delay"). `getPlatformMetrics(access, { sections })` reads only those (workforce, payroll, attendance); leave alone rebuilt the whole leave report, 4.3 s, for nothing on screen. Top band 8.7–14 s → 5.7 s on production. **Sales is off the list too** (18 Dec, "Fix the sales read"): its one figure here, the Sales linkage bar, built the whole sales dashboard (3.2–4.1 s); it is `PublishedClosingSales.managerLinkageRate`, from the rows the published closing already loads, the same 18 of 23 managers on production. A new figure from another section joins the list in the same PR. Starting the second band beside the first was measured and refused: whole page −6 s, but the top band +3 s and a probation card ran out its 8 s budget. The expense map never geocodes a Meeting/Other label (`isNonTravelDestinationLabel`). Pinned by `tests/admin-landing-slim-reads.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
