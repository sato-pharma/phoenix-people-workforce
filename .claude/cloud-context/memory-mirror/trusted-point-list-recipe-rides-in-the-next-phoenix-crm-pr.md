---
name: trusted-point-list-recipe-rides-in-the-next-phoenix-crm-pr
description: "One unmerged docs commit (the recipe for validating a rep's whole waiting list on trusted points) on origin branch codex/yara-trusted-point must be carried into the NEXT Phoenix CRM PR — parked 7 Dec 2026 because a docs-only PR is never put to the owner."
metadata:
  node_type: memory
  type: project
  originSessionId: 11c0affa-df67-49d8-821a-bcfdd2b1e19d
  modified: 2026-12-07T07:28:12.272Z
---

Parked by the session that ran the job, 7 Dec 2026 ~09:30 Cairo. This is my own parking decision under AGENTS.md §6 ("a small PR is never put to him at all … widen it or park it"), not the owner's words.

- Branch `codex/yara-trusted-point` on origin, tip `bea0f0eb52d69bc73eeffb1ce106d7ed9520f655`, one commit on top of `origin/main` at `ad04a39e0`.
- Touches only `docs/owner-operations-recipes.md`: a new recipe under "Phoenix CRM", "Validate a rep's whole waiting list on trusted points". No PR is open for it.
- The job itself is done on production and needs no code: Yara Youssef Mohamed (PD-0043, Pedia, Dakahlia 3, `SEAT-PED-REP-D23`) went from 6 validated and 115 waiting to 79 validated and 42 waiting. Pre-images are in `phoenix_crm_backup_20261206`.

**Why:** the recipe file itself orders that a first-time operation leaves its recipe; a docs-only PR costs about 28 CI minutes and is not his to triage.

**How to apply:** the session that opens the next PR touching `src/lib/phoenix-crm`, a Phoenix CRM screen or `scripts/owner-ops.ts` runs `git merge origin/codex/yara-trusted-point` (or cherry-picks `bea0f0eb5`) into that branch before pushing, names it in the PR body, then deletes this note and its inbox line. Related: [[when-he-says-do-it-claude-does-it-from-the-code]], [[no-validation-without-a-photo-unless-he-says]].
