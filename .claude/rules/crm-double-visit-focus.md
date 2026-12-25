---
paths:
  - "src/lib/double-visit-analytics/service.ts"
  - "tests/private-calendar-double-visit-days*"
---

# Module memory — Field CRM — the double-visit focus panel on a manager's home

**Scope:** The double-visit panel on a District Manager's and a National Sales Manager's home: whose days it reads, the field set it leaves out, and the settled weeks it counts from a copy up to an hour old.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Moved out of `crm` on 3 Nov 2026 so its injected pointer stays under the 4,000-byte margin
`tests/module-memory.test.ts` enforces (4,078 bytes with the settled-weeks rule). **`crm` keeps every glob it had**, so a
session working on these files loads BOTH files — nothing that used to arrive stopped arriving.

- 🔴 **THE PORTAL DOUBLE-VISIT FOCUS PANEL READS ONLY THE DAYS ITS OWN PEOPLE VISITED — NEVER EVERY DOUBLE VISIT SINCE JANUARY** (28 Oct 2026, "now fix the double-visit read"). Its people are the viewer plus the probationers it shows (the first 8 by days remaining, sliced BEFORE the read; 9 people at most, `DOUBLE_VISIT_FOCUS_MAX_PEOPLE`); `findDoubleVisitFocusDays` finds their days with no day cap, and `readListedDayRuns` reads those whole days in runs of 7, four at a time, sorted back to id order. Never cap it at 31 days, never send all days in one request (the URL limit answers an empty set silently), never drop the sort. 163,189 buffers became 58,331 for a manager alone, about 159,000 at worst. Pinned by `tests/private-calendar-double-visit-days.test.ts`. Account: `docs/crm-double-visit-focus-read.md`.
- 🔴 **THE FOCUS PANEL ALONE LEAVES THE PHOENIX FIELD SET OUT OF ITS READ (`withoutVisitDetail`) — THE REPORT PRINTS THOSE COLUMNS THROUGH THE SAME LOADER** (2 Nov 2026, "fix the portal home slow opens"). The panel only counts, and the field set was more than half of each request's bytes on every manager's landing (494 KB against 219 KB for one week; the whole open fell from 11.3 MB to 6.1 MB). `tests/portal-home-card-reads.test.ts` pins that exactly one caller passes it and that the tallies never read `phoenix_detail`. Account: `docs/crm-double-visit-focus-read.md`.
- 🔴 **THE FOCUS PANEL ALONE COUNTS WEEKS MORE THAN 7 DAYS OLD FROM A COPY UP TO AN HOUR OLD; THE LAST 7 DAYS ARE ALWAYS LIVE** (owner, 3 Nov 2026, "fix the manager's double-visit panel on the home", then "Yes, one hour is fine"). The hour is his word: never widen it, and never pass `shareSettledWeeks` from another reader, because the report, the private calendar and the scoring engine read this loader live. Credit is still decided on every open from that open's identity overrides and directory, so only the visits can be an hour old. An empty or failed week is never kept. A first open after a deploy or an expired hour still pays the read. Pinned by `tests/private-calendar-double-visit-days.test.ts` and `tests/shared-read-cache.test.ts`. Account: `docs/crm-double-visit-focus-read.md`.
- 🔴 **THE FOCUS PANEL ASKS FOR ITS VIEWER'S DAYS AND EVERY RECENT DAY'S VISITS AT ONCE; ONLY THE PROBATIONERS' DAYS WAIT FOR THE ROSTER** (25 Dec 2026, "fix the double visit card"; 3 to 16 s on production). It learned who is on probation, then asked which days its people had, then read them, each step waiting for the slowest answer of the one before. `startFocusDayReaders` asks for the viewer's own days and the identity overrides from the session's id; `readRecentFocusRows` reads the 8 to 14 newest days whole, the ones no settled week holds (`recentDoubleVisitDays`), and the listed days are kept after. Never move either below the first `await`. The recent days stay live and are never shared. Pinned by `tests/private-calendar-double-visit-days.test.ts` and `tests/portal-home-card-reads.test.ts`. Account: `docs/crm-double-visit-focus-read.md`.
- 🔴 **THE FOCUS PANEL STARTS ITS SCHEMA PROBE, DIRECTORY, PROBATION ROSTER AND PROBATION PROGRESS READS TOGETHER, AND AWAITS THE PROGRESS ONLY AT THE WATCHLIST** (30 Nov 2026, "make the employee portal home open fast"; the panel was p50 6.3 s, max 32 s on production). None needs another's answer, yet they ran one after another, and the visit reads waited for the progress read. A "not ready" probe still answers null; every read started early carries a no-op catch so an early return leaves no unhandled rejection. Never put an `await` back between them. Pinned by `tests/portal-home-card-reads.test.ts`. Account: `docs/crm-double-visit-focus-read.md`.
<!-- module-memory:rules:end -->

**Memory notes (12):** `.claude/module-notes/crm-double-visit-focus.md` — open it before acting on anything this module's notes may cover.
