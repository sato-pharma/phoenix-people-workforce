---
paths:
  - "scripts/module-memory/**"
  - "scripts/cloud-mirror/**"
  - "scripts/{sync-cloud-context,memory-index-budget,memory-index-reachability}*"
  - "docs/{module-memory,memory-index-budget}*"
---

# Module memory — Sessions — the memory system: module memory, the index and the cloud mirror

**Scope:** The memory system itself: module memory's build, the strict check and the health list, its sizes (soft, split, max) and the 1,200-byte bullet limit, the upkeep that splits a module into continuations, the inbox of unfiled notes, the memory index floor, reachability, the cloud mirror and its refresh, and how to sweep the store for stale claims.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **MEMORY UPKEEP NEVER FAILS A PR — `build.mjs --check` REFUSES REAL DAMAGE ONLY, AND EVERYTHING ELSE IS A `--health` ITEM THE FOLD DOES ITSELF** (owner, 2026-12-21: memory "should help Claude work, not become a second project"). An orphan note is an inbox line, a big file is split by `scripts/module-memory/maintain.mjs` into `<module>-continued`, a long pointer fits itself. Never turn a health item back into a failure, never add a size gate under 100,000 bytes, and never hand-split a module the upkeep can split — `docs/module-memory.md`, "Self-managing memory".
- 🔴 **A NOTE'S TITLE NEVER CARRIES A PERSON'S NAME OR HR ID** (owner, 2026-12-24: "Clean the 26 titles"). The notes are private, but their titles are listed here in `.claude/module-notes/` and `scripts/module-memory/assignments.json`, and this repository is public. Name the line, the area and the date instead (`hand-pins-pedia-fayoum-2026-12-20`); the person goes inside the note. `b-10-is-the-owner-himself` is the one title kept, because these rules already say it.
<!-- module-memory:rules:end -->

**Memory notes (10):** `.claude/module-notes/sessions-memory.md` — open it before acting on anything this module's notes may cover.
