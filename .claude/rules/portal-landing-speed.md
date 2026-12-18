---
paths:
  - "src/components/employee-portal/landing-later.tsx"
  - "src/components/employee-portal/rep-best-order*.tsx"
  - "src/components/employee-portal/portal-command-center.tsx"
  - "tests/portal-landing-light-open*"
---

# Module memory — How fast the portal landing opens

**Scope:** How fast the portal landing opens on a weak signal: what it downloads, which cards stream after it, the client cards placed from landing-later.tsx, the Best order view fetched on press, the topbar panels and the pages a link prepares.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE LANDING NEVER WAITS FOR A CARD** (2026-11-01, "fix the portal home slow opens"). Plan adherence, the person's own interviews, the CV folders and the Early Birds ride running on their own snapshot fields (`streamLandingCards`, `Streamed<T>`), and a rep's day on `repTodayPlanPromise`; each fills in under its own Suspense. Only a caller that renders them through Suspense may ask: the JSON home route and the Training Manager's page must not, because a promise serializes to `{}`. Each read catches its own failure, which is what makes it safe to hand over running.

- 🔴 **NO LINK BUILDS A PAGE NOBODY TAPPED, AND THE MEDICAL REP'S SLOW HOME CARDS STREAM — A PAGE CHANGE MUST LAND INSIDE ONE SECOND** (owner, 2026-10-23). No portal `<Link>` takes `prefetch` or `unstable_dynamicOnHover`, and `next.config.ts` leaves `experimental.dynamicOnHover` off — each rendered a whole page for a row a finger merely crossed. The rep landing asks `getPortalHomeSnapshot` for `streamRepCards: true`, and `MedicalRepCommandCenter` never awaits a card: each is an `async` component under its own `<Suspense>`. Never await a card in the centre, never fold the four reads back into the snapshot's wait; a slow page gets a faster loader, never a prefetch. Account: `docs/agents-owner-rules.md`, "A page change lands inside one second". Pinned by `tests/portal-link-prefetch.test.ts` and `tests/portal-rep-navigation-speed.test.ts`.

- 🔴 **A HEAVY PORTAL PAGE IS REMEMBERED PER SCOPE UNDER A BARE TAG ITS WRITES DROP — NEVER PER VIEWER, AND NEVER WITHOUT THE WRITER CALLING THE BUST** (2 Nov 2026, the speed root cause, Stage 2: Weekly Stock and Phoenix Ranks). The tag is declared in `src/lib/dashboard/invalidation.ts`, the key carries every viewer input the build reads and nothing that names the person, the TTL is a backstop, and a degraded or oversize answer goes through `serve-uncached.ts` so the cache never keeps it. The Business Review is NOT remembered: it reads the live engine (AGENTS.md §4), and that rule outranks any speed gain.

- 🔴 **TOPBAR PANELS LOAD ON FIRST USE — NO STATIC IMPORT** (19 Nov 2026, "Lazy-load the panels"). Never import `in-app-notifications-panel`, `internal-messages-panel`, `calculator-panel`, `calendar-panel`, `desk-notes-panel` or `employee-quick-card-panel` statically. Each trigger (the bell, the envelope, the calculator, calendar, notes and employee-card buttons) keeps its button, its unread count, the pulse subscription and the calls, and fetches its body through `next/dynamic` when the page goes idle, on hover or focus, or on the click. "My email" travels with the messages body. A failed load (a tab left open across a deploy) shows `TopbarPanelLoadFailed` with a Reload inside the panel, never the page error. One static import puts all of it back into every page (about 18 KB gzipped); `import type` is free. The rules are written in `src/components/layout/lazy-topbar-panel.tsx`, and `tests/topbar-lazy-panels.test.ts` pins them. The desk calendar, notes pad and employee quick card (9 Dec 2026) each PIN open through `desk-tool.tsx` and share `desk-panel-frame.tsx`; the quick card reads `/api/employees/quick-card`, never the full directory. Account: `docs/topbar-desk-tools.md`.

- 🔴 **THE LANDING IS ONE DOWNLOAD FOR EVERY ROLE, SO A ROLE'S CLIENT CARD IS PLACED FROM `landing-later.tsx`, NEVER FROM ITS OWN FILE** (owner, 19 Dec 2026: "shrink the Today tab for weak signal"). A rep on a weak signal was downloading the hiring manager's interview card, the Marketing Manager's inbox, the managers' CV folders row, the CRM form kit for one "Best order" button and the map code before his day answered a tap. Each is now `next/dynamic` in `src/components/employee-portal/landing-later.tsx` (the server still renders it; only the code moves), "Best order" downloads `rep-best-order-view.tsx` on the press, and `CrmButton` lives in `phoenix-crm/crm-button.tsx`, which `ui.tsx` re-exports. The landing's own code went from about 249 KB to 113 KB compressed (dev build). A new client card on any role's home goes in `landing-later.tsx`. Pinned by `tests/portal-landing-light-open.test.ts`.

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
