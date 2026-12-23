---
name: satoslim-1054-rides-in-the-next-satoslim-pr
description: "DONE 22 Dec 2026: the Meta health break-proof rule line (closed PR 1054) reached main inside PR 1425; nothing left to cherry-pick, and the old GitHub branch codex/satoslim-meta-breakproof-rules was deleted 23 Dec 2026 on the owner's word"
metadata:
  node_type: memory
  type: project
  originSessionId: bfe24421-7113-4cf0-a89a-20cb1c3d4a74
  modified: 2026-12-09T11:54:19.873Z
---

**DONE, 22 Dec 2026:** PR 1425 carried the rule line and is merged. Do NOT cherry-pick it again. The GitHub branch was deleted on 23 Dec 2026 on his word ("delete codex/satoslim-meta-breakproof-rules from GitHub too"); `refs/pull/1054/head` still holds its commit `96f560947f`. See [[satoslim-comment-replies-wait-for-meta]]. Below is the history.

**What was waiting:** commit `d5df82435` adds one rule line to `.claude/rules/satoslim-orders.md`. The line says the Meta health page's main-account watch and its dated warnings note are break-proven by `tests/satoslim-meta-health.test.ts`, with seven breaks in `health-shape.ts` that each failed a test on 9 Dec 2026. CI passed on it.

**Where it is:** only on GitHub's branch `codex/satoslim-meta-breakproof-rules`, at tip `96f560947f` (main merged in twice on top). No worktree or local branch is left.

**What happened, 9 Dec 2026:**
- The owner said "roll 1054 into the next Satoslim PR". No Satoslim PR was open, so PR 1054 was parked as a draft.
- It then conflicted with main's memory-mirror refreshes twice, each fix costing a CI run.
- He chose "Close it". PR 1054 was closed at 13:54 Cairo with its branch kept.

**Why:** a small rules-only PR is never put to him for a merge of its own (AGENTS.md §6). It rides with real work.

**How to apply:**
- The session that opens the next PR touching `src/lib/satoslim-orders/**`, `src/components/admin/satoslim/**` or `app/**/satoslim/**` runs `git fetch origin codex/satoslim-meta-breakproof-rules`, then `git cherry-pick d5df82435`.
- Take only the rule line. Drop the commit's `.claude/cloud-context/README.md` hunk and re-run `node scripts/sync-cloud-context.mjs` instead.
- Once that PR merges, delete the remote branch `codex/satoslim-meta-breakproof-rules` and this note.

Related: [[satoslim-meta-ad-accounts-and-fix-plan]], [[hold-a-whole-feature-for-one-pr-even-when-he-asks-in-pieces]].
