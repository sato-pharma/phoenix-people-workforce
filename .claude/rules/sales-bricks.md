---
paths:
  - "src/lib/sales/brick-suggestions.ts"
  - "src/lib/sales/normalizer/brick-centroids.ts"
  - "tests/brick-*"
---

# Module memory — Sales — the brick and block master: reallocation, twins and area moves

**Scope:** The Source of Sales brick and block master itself: the 668-brick reallocation and the bricks it missed, duplicate brick ids and name twins, a brick's area owned by its block, the restamps a brick or block move needs, and hand-corrected brick pins.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **BUILD GEO INDEX KEEPS A BRICK IN ITS OWN AREA: A MOVED BRICK KEEPS THE POINT PLACED ON ITS OLD ID, AND A SAME-NAMED PLACE IN ANOTHER AREA IS NEVER STORED** (25 Dec 2026). Seven of 698 points stood in the right region and another rep's area, because the only check was the region; المعصره of Belqas stood in Mit Ghamr and took five Dakahlia 2 doctors. In `buildBrickCentroids` (`normalizer/brick-centroids.ts`), `planInheritedPins` runs first, `standsInAnotherArea` drops an answer (counted as flagged, the brick stays without a point until a person places it), and a failed read of the saved points stops the build. 🔴 Never store such an answer under a status instead: several readers take the nearest point whatever its status. 🔴 Two bricks on one exact coordinate both leave the Territory map, so a second brick of one village takes another real spot in it. Pinned by `tests/brick-point-build-keeps-its-area.test.ts`. Recipe: `docs/owner-operations-recipes.md`, "Put a brick's map point in the right town".
<!-- module-memory:rules:end -->

**Memory notes (16):** `.claude/module-notes/sales-bricks.md` — open it before acting on anything this module's notes may cover.
