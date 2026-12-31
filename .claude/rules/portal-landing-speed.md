---
paths:
  - "src/components/employee-portal/landing-later.tsx"
  - "src/components/employee-portal/rep-best-order*.tsx"
  - "src/lib/employee-portal/frame-first.ts"
  - "app/employee-portals/layout.tsx"
  - "app/employee-portals/page.tsx"
  - "src/components/employee-portal/portal-command-center.tsx"
  - "tests/portal-landing-light-open*"
  - "tests/portal-frame-waits*"
  - "public/manifest.json"
  - "public/shortcuts/**"
  - "tests/home-screen-shortcuts*"
  - "tests/manager-cards-waits*"
  - "tests/support/round-trips.ts"
---

# Module memory — How fast the portal landing opens

**Scope:** How fast the portal landing opens on a weak signal: what it downloads, which cards stream after it, the client cards placed from landing-later.tsx, the Best order view fetched on press, the topbar panels and the pages a link prepares.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE LANDING NEVER WAITS FOR A CARD** (2026-11-01, "fix the portal home slow opens"). Plan adherence, the person's own interviews, the CV folders and the Early Birds ride running on their own snapshot fields (`streamLandingCards`, `Streamed<T>`), the Marketing Manager's annual leave left on `leaveLeftCard`, and a rep's day on `repTodayPlanPromise`; each fills in under its own Suspense. Only a caller that renders them through Suspense may ask: the JSON home route and the Training Manager's page must not, because a promise serializes to `{}`. Each read catches its own failure, which is what makes it safe to hand over running.

- 🔴 **THE PORTAL'S FRAME IS READ BEFORE THE HOME PAGE'S CARDS, AND ONLY WHERE A FRAME IS DRAWN** (25 Dec 2026, "fix the portal home page"). Next.js renders the layout and the page side by side, and nothing reaches the phone until the frame (sidebar and topbar) has its data, so every STREAMED card starts through `startAfter(cardsAfter, …)` once it does (`src/lib/employee-portal/frame-first.ts`). A new streamed card in `getPortalHomeSnapshot` goes through its `card(streamed, …)`; a read the page body awaits never waits, and no card waits past 2 s. `portalFrameStarts()` stays the layout's FIRST line, before any await, or the page finds no gate and the cards go back in the frame's way. A tap from another portal page draws no frame, so nothing waits there. Pinned by `tests/portal-home-card-reads.test.ts`, which runs Next.js's own renderer. Account: `docs/performance-engineering-standards.md`, "The frame before the cards".

- 🔴 **THE FRAME'S READS LEAVE TOGETHER, NEVER ONE BEHIND ANOTHER — `warmAccessChecks()` STARTS THE PERMISSION MATRIX AND THE MODULE LOCKS BESIDE THE SIGN-IN CHECK** (26 Dec 2026, "speed up portal home"). Each round trip is about 130 ms on production and every portal page waits for all of them, so a new read of the shell joins its one `Promise.all` and never awaits another inside itself. It stays behind `if (cookieValue)`, or a stranger's request reads the database. Never put an account lookup back in `resolvePortalCurrentUser`: accounts are stored in capitals and the ids in hand are folded to small letters, so it matched nobody for seven months. Pinned by `tests/portal-frame-waits.test.ts`, which counts the waits. Account: `docs/performance-engineering-standards.md`, "The frame's questions, asked together".

- 🔴 **A MANAGER'S CARDS EACH ASK THEIR QUESTIONS TOGETHER: ONE WAIT, NOT FOUR** (26 Dec 2026, "speed up manager cards"). The CV folders asked for the seats, then the sends, then every CV in them, then his opens; the Early Birds asked for the fortnights, the winners, their employee rows, then the areas. `listManagerFolderCounts` starts the seats, his sends and his opens at once and never reads a CV, because the card prints counts. The Early Birds read brings the two newest closed fortnights' winners with their employee row on one join; another fortnight is a second read only when neither has a winner. Never start a read inside one of these after an `await` that does not feed it. A failed read still fails its card and never prints a zero. Pinned by `tests/manager-cards-waits.test.ts`, which counts the waits. Account: `docs/performance-engineering-standards.md`, "The managers' three slow cards".

- 🔴 **NO LINK BUILDS A PAGE NOBODY TAPPED, AND THE MEDICAL REP'S SLOW HOME CARDS STREAM — A PAGE CHANGE MUST LAND INSIDE ONE SECOND** (owner, 2026-10-23). No portal `<Link>` takes `prefetch` or `unstable_dynamicOnHover`, and `next.config.ts` leaves `experimental.dynamicOnHover` off — each rendered a whole page for a row a finger merely crossed. The rep landing asks `getPortalHomeSnapshot` for `streamRepCards: true`, and `MedicalRepCommandCenter` never awaits a card: each is an `async` component under its own `<Suspense>`. Never await a card in the centre, never fold the four reads back into the snapshot's wait; a slow page gets a faster loader, never a prefetch. Account: `docs/agents-owner-rules.md`, "A page change lands inside one second". Pinned by `tests/portal-link-prefetch.test.ts` and `tests/portal-rep-navigation-speed.test.ts`.

- 🔴 **A HEAVY PORTAL PAGE IS REMEMBERED PER SCOPE UNDER A BARE TAG ITS WRITES DROP — NEVER PER VIEWER, AND NEVER WITHOUT THE WRITER CALLING THE BUST** (2 Nov 2026, the speed root cause, Stage 2: Weekly Stock and Phoenix Ranks). The tag is declared in `src/lib/dashboard/invalidation.ts`, the key carries every viewer input the build reads and nothing that names the person, the TTL is a backstop, and a degraded or oversize answer goes through `serve-uncached.ts` so the cache never keeps it. The Business Review is NOT remembered: it reads the live engine (AGENTS.md §4), and that rule outranks any speed gain.

- 🔴 **TOPBAR PANELS LOAD ON FIRST USE — NO STATIC IMPORT** (19 Nov 2026, "Lazy-load the panels"). Never import `in-app-notifications-panel`, `internal-messages-panel`, `calculator-panel`, `calendar-panel`, `desk-notes-panel` or `employee-quick-card-panel` statically. Each trigger (the bell, the envelope, the calculator, calendar, notes and employee-card buttons) keeps its button, its unread count, the pulse subscription and the calls, and fetches its body through `next/dynamic` when the page goes idle, on hover or focus, or on the click. "My email" travels with the messages body. A failed load (a tab left open across a deploy) shows `TopbarPanelLoadFailed` with a Reload inside the panel, never the page error. One static import puts all of it back into every page (about 18 KB gzipped); `import type` is free. The rules are written in `src/components/layout/lazy-topbar-panel.tsx`, and `tests/topbar-lazy-panels.test.ts` pins them. The desk calendar, notes pad and employee quick card (9 Dec 2026) each PIN open through `desk-tool.tsx` and share `desk-panel-frame.tsx`; the quick card reads `/api/employees/quick-card`, never the full directory. Account: `docs/topbar-desk-tools.md`.

- 🔴 **THE LANDING IS ONE DOWNLOAD FOR EVERY ROLE, SO A ROLE'S CLIENT CARD IS PLACED FROM `landing-later.tsx`, NEVER FROM ITS OWN FILE** (owner, 19 Dec 2026: "shrink the Today tab for weak signal"). A rep on a weak signal was downloading the hiring manager's interview card, the Marketing Manager's inbox, the managers' CV folders row, the CRM form kit for one "Best order" button and the map code before his day answered a tap. Each is now `next/dynamic` in `src/components/employee-portal/landing-later.tsx` (the server still renders it; only the code moves), "Best order" downloads `rep-best-order-view.tsx` on the press, and `CrmButton` lives in `phoenix-crm/crm-button.tsx`, which `ui.tsx` re-exports. The landing's own code went from about 249 KB to 113 KB compressed (dev build). A new client card on any role's home goes in `landing-later.tsx`. Pinned by `tests/portal-landing-light-open.test.ts`.

- **HOLDING THE PHOENIX ICON ON AN ANDROID PHONE OFFERS MY VISITS AND SUBMIT EXPENSE, WITHOUT THE HOME PAGE** (owner, 26 Dec 2026, "BUILD 140": in 14 days 938 of the reps' 1,736 starts passed the home page only to reach Phoenix CRM). `shortcuts` in `public/manifest.json`; the list is ONE for every role, so each address must land everybody somewhere of their own (a rep's Submit expense goes on to Expenses, a signed-out phone signs in and comes back). iPhone shows none. A phone that already has the icon picks a change up by itself within days. A page that moves takes its shortcut with it: `tests/home-screen-shortcuts.test.ts`.

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
