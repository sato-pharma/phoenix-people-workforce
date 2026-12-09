---
name: satoslim-1054-rides-in-the-next-satoslim-pr
description: "PR 1054 (one rule line, the Meta health break-proof) is parked as a draft — the NEXT Satoslim PR must carry its commit d5df82435, then close 1054 as carried; owner's word 9 Dec 2026"
metadata:
  node_type: memory
  type: project
  originSessionId: bfe24421-7113-4cf0-a89a-20cb1c3d4a74
  modified: 2026-12-09T11:41:19.302Z
---

PR 1054 (`codex/satoslim-meta-breakproof-rules`, commit `d5df82435`) adds one rule line to `.claude/rules/satoslim-orders.md`. The line says the Meta health page's main-account watch and its dated warnings note are break-proven by `tests/satoslim-meta-health.test.ts`, with seven breaks that each failed a test on 9 Dec 2026. It also refreshes `.claude/cloud-context/README.md`. CI passed (`validate` + `checks`).

The owner said, 9 Dec 2026: "roll 1054 into the next Satoslim PR". No other Satoslim PR was open, so 1054 was turned into a draft with a comment saying the same.

**Why:** a small rules-only PR is never put to him for a merge of its own (AGENTS.md §6); it rides with real work.

**How to apply:**
- The session that opens the next PR touching `src/lib/satoslim-orders/**`, `src/components/admin/satoslim/**` or `app/**/satoslim/**` cherry-picks `d5df82435` onto its branch. Take only the rule line: re-run `node scripts/sync-cloud-context.mjs` rather than keeping the old README hunk.
- Once that PR merges, close 1054 as carried.
- Its worktree `_wt-satoslim-meta-breakproof-rules` was retired on 9 Dec 2026 on his word ("retire … now"). The branch `codex/satoslim-meta-breakproof-rules` stays, on GitHub and locally, at `7b6c07242e` (main merged in on top of `d5df82435`).
  - Fetch the branch, then cherry-pick `d5df82435`, never the merge commit.
  - When 1054 closes, its local branch can go too. `new-session.mjs --remove` refuses while 1054 is open, because it deletes the branch.
- Delete this note then.

Related: [[satoslim-meta-ad-accounts-and-fix-plan]], [[hold-a-whole-feature-for-one-pr-even-when-he-asks-in-pieces]].
