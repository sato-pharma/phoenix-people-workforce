---
paths:
  - "src/components/phoenix-crm/list-tab.tsx"
  - "src/components/phoenix-crm/list-flow-{load,screens}.ts"
  - "src/components/phoenix-crm/list-screen-kit.ts"
  - "src/components/phoenix-crm/request-order.ts"
  - "tests/phoenix-crm-list-light-open*"
---

# Module memory — How fast the Phoenix CRM List opens

**Scope:** How fast the Phoenix CRM List opens on a weak signal: what the List tab and its board download first, and the screens a tap opens, which follow through list-flow-screens.ts.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE LIST OPENS WITHOUT THE SCREENS A TAP OPENS** (owner, 19 Dec 2026: "shrink the List"). `list-tab.tsx` and the board (`customer-list-board.tsx`) import no tapped screen as a value: the customer page, Validate, the place, grade, drop and request screens, the Super Admin's screens, the photo ask card and the Requests cards all come through ONE barrel, `list-flow-screens.ts`, which `list-flow-load.ts` downloads the moment the list is on screen. A tap quicker than the signal shows "Opening"; a lost download offers Try again. The list's light half (`listUrl`, `listBoardUrl`, `placesDaysText`, the screen types) lives in `list-screen-kit.ts`, and `sortRequests` in `request-order.ts`; both old files re-export them. About half the List's own code moved out of its first download (dev build). A new List screen goes in the barrel. Pinned by `tests/phoenix-crm-list-light-open.test.ts`.

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
