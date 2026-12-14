---
paths:
  - "src/lib/sales/make-it-happen/**"
  - "src/components/sales/make-it-happen/**"
  - "app/**/make-it-happen/**"
  - "tests/*make-it-happen*"
---

# Module memory — Make It Happen — the forecast planner, its team list and its Excel and PDF

**Scope:** The Make It Happen forecast: who plans which rows, the per-person team list, the per-brick forecast, and the Excel and PDF files — the brick tabs per District Manager, then per medical rep.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

🔴 **`sales-closing` KEEPS EVERY GLOB IT HAD, so a Make It Happen file loads the PAIR** — every money and golden rule (the closing is the only sales truth, units never added across products) stays THERE and still arrives. Make It Happen reads the closing; it never decides a closing number.

### Moved out of `sales-closing` on 2026-11-14 — the pointer split (see scripts/module-memory/modules.mjs)

- 🔴 **MAKE IT HAPPEN'S "YOUR TEAM" LISTS NO ONE WHO HAS LEFT UNLESS THEY HOLD A TARGET OR SALES IN THE SELECTED PERIOD ITSELF** (NSM report, 2026-10-26: nine of eighteen "No target" rows had resigned or declined their offer). The rep rows include the closed trend months that feed the pace, so `isListedOnTeam` (`make-it-happen/team-roster.ts`, over `isTerminalEmploymentStatus`) filters ONLY the per-person list and its counts — `lines`, `overall` and the pace still read every row. A Pedia row with no Sato product in scope reads "Sato · No target" (`teamRowSatoHalf`), never a bare meter. Pinned by `tests/make-it-happen.test.ts`.
- 🔴 **MAKE IT HAPPEN'S EXCEL HAS ONE TAB PER LEVEL — "District Managers", "Medical Reps", "Bricks" — NEVER ONE TAB PER MANAGER, NEVER ONE PRODUCT × BRICK LIST** (owner, 2026-11-14: "a tab called district managers … Same for medical reps. Then for bricks … start from the big region … area brick"). Bricks runs region → area → brick. A level tab appears only when the file holds MORE THAN ONE of that level (a DM's own file has no District Managers tab; a rep's has Bricks only). `groupBricksByDistrict` / `groupBricksByRegion` (`export-document.ts`) file each brick under the rep, area and region of its LATEST closed month (`brickCover` / `repManager` / `areaRegion`, `workspace.ts`); empty buckets read "Vacant seat", "No District Manager", "No region", "No area". Every total is value and each tab adds up to the brick forecast. A manager's name stands alone, never "District Manager" after it. Pinned by `tests/make-it-happen.test.ts`.
- 🔴 **BOTH FILES CARRY THE DETAIL PER PRODUCT, PER REP, PER REGION — the Excel tab "By region, rep and product" (before Bricks) and the PDF section after the product tables** (owner, 2026-11-15: "show the deatils per product per rep per region"). It is the detail, not a level tab, so it appears in EVERY file that has brick sales, a rep's own included. `groupProductsByRegionAndRep` (`export-document.ts`) builds it from the same brick rows as the Bricks tab: one table per region, a row per rep × product with that product's own units, and a rep or region total in VALUE only. A vacant seat under one District Manager is kept apart from another's. Pinned by `tests/make-it-happen.test.ts`.
- 🔴 **A REGIONAL MANAGER USES MAKE IT HAPPEN IN THE PORTAL, FOR HIS OWN REGION ONLY** (owner, 2026-11-14: "Yes, own region"). Nine roles now: the eight earlier ones plus Regional Manager, in MAKE_IT_HAPPEN_PORTAL_ROLES (scope.ts), showMakeItHappenTab (employee-portal/navigation.ts) and the portal row in system-navigation.ts. His bound is the sales scope's seat areas (vsTargetBoundFromSalesScope), so he sees his region's reps and bricks, never the whole line; a Regional Manager whose seat gives no areas reads nothing (fails closed). The CEO is still not a Make It Happen role. Pinned by tests/make-it-happen.test.ts.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
