---
name: trusted-point-list-recipe-rides-in-the-next-phoenix-crm-pr
description: "DONE, nothing parked: the three Phoenix CRM recipes that were parked on 7-8 Dec 2026 are all on main (PR 1018 and PR 1019). Kept only as the record of where they went."
metadata:
  node_type: memory
  type: project
  originSessionId: 11c0affa-df67-49d8-821a-bcfdd2b1e19d
  modified: 2026-12-08T15:13:02.525Z
---

Parked by the session that ran the job, 7 Dec 2026 ~09:30 Cairo. This is my own parking decision under AGENTS.md §6 ("a small PR is never put to him at all … widen it or park it"), not the owner's words.

- Branch `codex/yara-trusted-point` on origin, tip `bea0f0eb52d69bc73eeffb1ce106d7ed9520f655`, one commit on top of `origin/main` at `ad04a39e0`.
- Touches only `docs/owner-operations-recipes.md`: a new recipe under "Phoenix CRM", "Validate a rep's whole waiting list on trusted points". No PR is open for it.
- The job itself is done on production and needs no code: Yara Youssef Mohamed (PD-0043, Pedia, Dakahlia 3, `SEAT-PED-REP-D23`) went from 6 validated and 115 waiting to 79 validated and 42 waiting. Pre-images are in `phoenix_crm_backup_20261206`.

- **A second parked recipe, 8 Dec 2026 ~15:40 Cairo (same parking decision, mine):** branch `claude/nostalgic-mccarthy-4d3791` on origin, tip `36ab09eece09eb326622cd26b8de6aabc4b0dd23`, one commit on `origin/main` at `6b36e6164`. Same file, new recipe "Validate a doctor for a rep who cannot capture his sign" (add to the rep's list, then "Same customer" from the other line's validated place). The job is done on production: Aya Ibrahim (B-7, `SEAT-AIF-REP-D13`), customer `c10ba5a1-dea4-4056-ba26-337d111d257b`. Carry both commits together; both insert under "Phoenix CRM" in the same file, so expect a small conflict.

- **A third parked recipe, 8 Dec 2026 ~15:45 Cairo (same parking decision, mine):** branch `claude/upbeat-easley-6398e6` on origin, tip `a8fd3a5853de9ea0a33b0b7eb5c8bf992d573842`, one commit on `origin/main` at `6b36e6164`. Same file, new recipe "Validate one account for every rep of an area" (find the rows by the point; "Same customer" refuses an AM pair whose names say two facility kinds; then approve the waiting rep's own rejected capture after all). The job is done on production: Amr Mohamed (B-186, `SEAT-CNS-REP-D24`), review `204204e0-e59a-4006-bd99-b1131b4906f0`. Carry all three commits together; it inserts after "Approve a rejected validation after all".

- **THE FIRST TWO MERGED, 8 Dec 2026 15:49 Cairo:** the trusted-points recipe and the Aya Ibrahim recipe are on `main` through PR 1018 (`sato-pharma/phoenix-people-workforce`, squash commit `7848efe0841512c26c3eb6308910ee597013e3bc`), merged on the owner's "merge 1018 when green". `bea0f0eb5` was cherry-picked into it. Never merge or cherry-pick `codex/yara-trusted-point` or `claude/nostalgic-mccarthy-4d3791` again. **STILL PARKED: the third recipe only** (`claude/upbeat-easley-6398e6`, tip `a8fd3a585`), written after PR 1018 was opened, so it is not in it; read at 15:52 Cairo it had no PR. The origin branch `codex/yara-trusted-point` was deleted on the owner's word on 8 Dec 2026 ~15:55 Cairo (and the local one); its tip `bea0f0eb5` is kept on origin as `refs/backups/codex-yara-trusted-point-20261208`.

- **THE THIRD IS CARRIED, 8 Dec 2026 ~17:10 Cairo:** `a8fd3a585` was cherry-picked (as `570b64f91`) into PR 1019 (`codex/crm-held-names-decide`, "refuse a doctor's held full name from the runner"), and PR 1019 MERGED 8 Dec 2026 17:09 Cairo (squash `2899359a977959fe809bb783c76b9ab7c478d7e0`) on the owner's "merge 1019 when green". **NOTHING IS PARKED ANY MORE: all three recipes are on `main`, and this note has no work left in it.** Never cherry-pick `a8fd3a585` again.

**Why:** the recipe file itself orders that a first-time operation leaves its recipe; a docs-only PR costs about 28 CI minutes and is not his to triage.

**How to apply:** the session that opens the next PR touching `src/lib/phoenix-crm`, a Phoenix CRM screen or `scripts/owner-ops.ts` cherry-picks `a8fd3a585` from `origin/claude/upbeat-easley-6398e6` into that branch before pushing (the file moved in PR 1018, so expect a small conflict), names it in the PR body, then deletes this note and its inbox line. Related: [[when-he-says-do-it-claude-does-it-from-the-code]], [[no-validation-without-a-photo-unless-he-says]].
