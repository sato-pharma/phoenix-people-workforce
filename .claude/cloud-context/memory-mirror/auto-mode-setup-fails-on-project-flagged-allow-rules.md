---
name: auto-mode-setup-fails-on-project-flagged-allow-rules
description: "/auto-mode-setup always fails in Phoenix with invalid_proposal \"removeFromPermissionsAllow[0] … removal offer\" — a Claude Code bug in its draft step, NOT any allow rule; the Phoenix environment was hand-written into ~/.claude/settings.json autoMode.environment instead (18 Dec 2026)"
metadata:
  node_type: memory
  type: project
  originSessionId: cebdb99b-58ba-4777-a8f6-89bf235db3d5
  modified: 2026-12-18T12:53:16.792Z
---

`/auto-mode-setup` (Claude Code 2.1.347; 2.1.352 has the same check) fails every time in Phoenix with `invalid_proposal`: "removeFromPermissionsAllow[0] is not a rule string the removal offer could have produced." It failed six times on 18 Dec 2026.

- **It is not caused by any allow rule.** It still failed in the worktree `_wt-amsetup-fix` with BOTH project allow lists emptied and 0 flagged rules at start-up. The same user settings PASSED in the empty folder `F:\amsetup-test`. So the draft model makes up a removal entry from the project's other content (docs, history) and the validator rejects the whole proposal. Only Anthropic can fix it; the report is in this session's scratchpad (`auto-mode-setup-fault-report.md`).
- **Workaround in place:** the setup's only output is `autoMode.environment`. 24 Phoenix lines were written by hand into `~/.claude/settings.json` (backup `~/.claude/backups/settings.json.2026-12-18-before-phoenix-environment.json`). Never re-run the setup expecting a different result; edit those lines instead. The same day (his "Add AEGIS") 7 of those lines gained AEGIS: the private repo `Omar-3-xx/aegis`, its live Railway site, its deploy route from `F:\AEGIS-deploy`, its worktree folders and `aegis-live.sh` (backup `…-before-aegis-environment.json`). His "Allow AEGIS worktrees" also added `Edit(//f/AEGIS-worktrees/**)` and `Edit(//f/AEGIS-wt/**)` to the personal allow list (89 rules).
- **WITHDRAWN on the same day:** "the cause is flagged rules in the project files". A worktree with none still failed.
- **Useful mechanics:** the start-up flagged list is in `claude.exe -p "reply ok" --debug-file <f>`, under "Ignoring dangerous permission". It prints before any model call. Auto mode prints rules unescaped (`Round(`), files store them escaped (`Round\(`).
- **A worktree inherits the primary's local rules:** `sync-worktree-env.mjs` re-copies `.claude/settings.local.json` at every session start unless `.claude/settings.local.nosync` exists. That marker is NOT gitignored.
- **Cleaned up on his "Clean them up" (18 Dec):** the test worktree `_wt-amsetup-fix` was retired. Its branch `codex/amsetup-fix` (commit 4112377e9, never a PR, a fix that did not hold) was deleted locally and on GitHub. Both test sessions were archived. Claude Code's delete check refused `rmdir F:\amsetup-test` as a drive-root folder, so that empty folder is his to delete.

**Why:** three "likely cause" guesses were taken back in one afternoon; test runs cost him a manual command each.
**How to apply:** for an auto mode setup fault, write `autoMode.environment` by hand from the project's facts instead of asking him to re-run the setup.

Related: [[a-refusal-is-named-never-unexplained]]
