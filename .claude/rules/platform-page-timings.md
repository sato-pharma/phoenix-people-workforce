---
paths:
  - "src/components/layout/page-timing-beacon.tsx"
  - "src/lib/observability/page-timing-*.ts"
  - "app/api/telemetry/page-timing/**"
  - "tests/page-timings.test.ts"
---

# Module memory — Platform — the page timer (how long each page took, from the browser)

**Scope:** The browser beacon that times each page load and each tap, what it may send, which page a reading is filed under, and the hourly page_timings rows the Slowest pages tab reads.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **A HARD LOAD IS FILED UNDER THE ADDRESS IT LOADED AT, AND ITS first_data COUNTS ONLY A READ ASKED BEFORE THE FIRST TAP AWAY** (owner, 18 Dec 2026: *"Fix the page timer"*). A tap starts no new document and the beacon sends when the tab hides, so it used to file the LIST's load under the ORDER WINDOW opened from it, with the window's first read as first_data: 16–39 s readings on `/admin/direct-orders/:id` that were the time spent reading the list. `PageTimingBeacon` takes `loadedPath` at mount; `reportSoftNavigation` records the first tap's start; `hardLoadFirstData` drops a read asked after it, and answers null when the address moved with no tap recorded — never another page's figure. Rows before the fix keep the old fault. Pinned by `tests/page-timings.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
