---
name: receipt-guides-finance-rides-in-the-next-direct-orders-pr
description: "Two unmerged receipt-books skill commits (Finance's guide + folder tidy + register-beside-generator guard) on origin branch codex/receipt-guides-finance must be carried into the NEXT direct-orders PR — owner's word, 5 Dec 2026."
metadata:
  node_type: memory
  type: project
  originSessionId: a67c4fab-5164-43ad-8dbe-6068b2da89b3
  modified: 2026-12-05T15:59:40.875Z
---

The owner, 5 Dec 2026 ~18:05 Cairo: "add the receipt-guides-finance commits to the next direct-orders PR".

- Branch `codex/receipt-guides-finance` on origin, tip `0ffa79eded40517663ecd97086b0e21152de9187` (also kept as `refs/backups/codex/receipt-guides-finance`). Two commits of 28 Nov 2026: `ff705b9d7` (Finance's guide, the fifth guide PDF, plus the hand-entry-review lines in the summary and managers' guide) and `0ffa79ede` (the receipt-books folder sorted into four recipient folders; `build.mjs` reads `register.json` from beside itself and refuses to run without it).
- Touches only `.claude/skills/direct-order-receipt-books/` (SKILL.md, generator/build.mjs, generator/guides.mjs), +99 −19. A `.claude/`-only PR is never put to him alone (AGENTS.md §6), so it rides with real direct-orders work.
- Merged cleanly onto origin/main at 5 Dec 2026 (merge-tree). Its local worktree was retired the same day; nothing exists only on the laptop.

**Why:** he chose to land it with the next direct-orders change rather than as a small PR of its own.

**How to apply:** the session that opens the next PR touching `src/lib/direct-orders`, a direct-orders screen or the receipt books runs `git merge origin/codex/receipt-guides-finance` (or cherry-picks `ff705b9d7` and `0ffa79ede`) into that branch before pushing, names it in the PR body, then deletes this note and its inbox line. Related: [[direct-order-receipt-books-everything]].
