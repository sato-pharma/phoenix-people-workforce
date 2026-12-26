---
paths:
  - "scripts/{new-session,sync-worktree-env,repo-doctor}*"
  - "scripts/lib/{provision-worktree,env-file-links}.mjs"
  - "docs/agents-worktree-and-machine-limits.md"
---

# Module memory — Git, worktrees and the shared primary checkout

**Scope:** Git mechanics in this repo and the worktrees sessions run in: branches and what a squash merge leaves behind, merging and `gh pr merge`, pushes and refs, which checkout a command is really acting on, husks and retirement, and the ways a parallel session collides with yours. The harness, the laptop and the memory system are `sessions`.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **`repo-doctor --strip-idle` NEVER REMOVES A `node_modules` THAT IS A LINK, AND REFUSES A WORKTREE A PARKED JOB NAMES.** A worktree's `node_modules` is a junction that frees nothing; only `.next` and a REAL `node_modules` folder are payload. A queued `cd "<wt>" && node waiter.mjs && next dev` chain has no process inside the folder for the PEB sweep to read, and a folder untouched for two hours looks the same finished or parked (2026-09-17: five stripped, three still wanted), so `scripts/worktree-references.mjs` reads every process's command line AND the source of the script it runs for the folder's name, in both the strip gate and the retirable list; an unreadable process list holds. `new-session.mjs --repair --nested` re-links a missing `node_modules` in a `.claude/worktrees/*` folder and writes nothing else. Pinned by `tests/worktree-references.test.ts`; account: `docs/agents-worktree-and-machine-limits.md`.
- 🔴 **A WORKTREE ADDS, CHANGES OR REMOVES A LIBRARY THROUGH THE LOCKFILE ROUTE, NEVER `pnpm add`** (owner, 14 Nov 2026: "install the qr library and alllow in worktrees"). Any pnpm install in a worktree deletes the PRIMARY's `node_modules` through the junction, so bash-guard C6 still refuses it — and its denial now names the route that works: write the exact version into `package.json`, commit and push, then run `node scripts/remote-check.mjs lockfile` in the background; `.github/workflows/lockfile.yml` regenerates `pnpm-lock.yaml` on GitHub and the script writes the files back into the checkout to commit. CI installs from that lockfile; the laptop's own `node_modules` has the library only once the primary installs after the merge, so a local test that imports it fails until then. Pinned by `tests/pnpm-worktree-guard.test.ts`.
- 🔴 **A WORKTREE'S `.env*` FILES ARE HARD LINKS TO THE PRIMARY'S, NEVER COPIES — EDIT ONE IN PLACE AND YOU EDIT THEM ALL** (credentials audit, 18 Nov 2026, finding 3). Copies left 18 stale sets of the production service key, cron secret and database password behind every rotation. `scripts/lib/env-file-links.mjs` links a missing file, re-links an identical or OLDER copy and a link the primary has replaced, keeps a file written after the primary's (`--force` re-links), never hands out a dated, backup or retired name, and removes a worktree's covered copy of one. Own values: delete the link, then write a fresh file. Pinned by `tests/worktree-provision-all.test.ts`; account: `docs/agents-worktree-and-machine-limits.md`, "A worktree's env files are hard links".
<!-- module-memory:rules:end -->

**Memory notes (67):** `.claude/module-notes/git-worktrees.md` — open it before acting on anything this module's notes may cover.
