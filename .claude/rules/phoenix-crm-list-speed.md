---
paths:
  - "src/components/phoenix-crm/list-tab.tsx"
  - "src/components/phoenix-crm/list-flow-{load,screens}.ts"
  - "src/components/phoenix-crm/list-screen-kit.ts"
  - "src/components/phoenix-crm/request-order.ts"
  - "src/components/phoenix-crm/team-flow-{load,screens}.ts"
  - "tests/phoenix-crm-list-light-open*"
  - "tests/phoenix-crm-team-light-open*"
---

# Module memory — How fast the Phoenix CRM List and Team tabs open

**Scope:** How fast the Phoenix CRM List and Team tabs open on a weak signal: what each tab downloads first, and the screens a tap opens, which follow through list-flow-screens.ts and team-flow-screens.ts.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE LIST OPENS WITHOUT THE SCREENS A TAP OPENS** (owner, 19 Dec 2026: "shrink the List"). `list-tab.tsx` and the board (`customer-list-board.tsx`) import no tapped screen as a value: the customer page, Validate, the place, grade, drop and request screens, the Super Admin's screens, the photo ask card and the Requests cards all come through ONE barrel, `list-flow-screens.ts`, which `list-flow-load.ts` downloads the moment the list is on screen. A tap quicker than the signal shows "Opening"; a lost download offers Try again. The list's light half (`listUrl`, `listBoardUrl`, `placesDaysText`, the screen types) lives in `list-screen-kit.ts`, and `sortRequests` in `request-order.ts`; both old files re-export them. About half the List's own code moved out of its first download (dev build). A new List screen goes in the barrel. Pinned by `tests/phoenix-crm-list-light-open.test.ts`.
- 🔴 **THE TEAM TAB OPENS WITHOUT THE SCREENS A TAP OPENS** (owner, 19 Dec 2026: "Shrink the Team page"). `team-tab.tsx` imports neither the plan board (a rep's week or month opened from a review row), the manager-plan sections, the double-visit inbox nor the Administrator's reversals as a value: they come through ONE barrel, `team-flow-screens.ts`, which `team-flow-load.ts` downloads the moment the team is on screen, and every one is drawn inside `WithTeamScreens` ("Opening" while it arrives, Try again if it is lost). About 45% of the tab's code moved out of its first download (dev build); on the low tablets the team's data had arrived about 1.3 s before the page was usable. A new tapped Team screen goes in the barrel. Pinned by `tests/phoenix-crm-team-light-open.test.ts`.

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
