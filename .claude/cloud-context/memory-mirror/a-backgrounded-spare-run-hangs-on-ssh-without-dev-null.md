---
name: a-backgrounded-spare-run-hangs-on-ssh-without-dev-null
description: A spare-laptop test run started as a background Bash task hangs on its first ssh unless stdin comes from /dev/null
metadata:
  node_type: memory
  type: feedback
  originSessionId: 87296ac8-97e6-490d-99cf-a321680c072e
  modified: 2026-12-08T01:29:13.545Z
---

A spare test run (`spare-test.ps1`, `spare-test-one.ps1`) started from the Bash tool with `run_in_background: true`
sat on its FIRST ssh call (`git rev-parse refs/spare/base`, an instant command) for over 6 minutes on 8 Dec 2026
(03:06–03:12 Cairo) and never moved; the spare itself was up and its test lock was free. The same kind of run with
`< /dev/null` at the end of the command finished in 30 seconds, and every later one did too.

**Why:** my reading, from one hang and about ten clean runs, not a controlled test: Windows OpenSSH does not exit while
its inherited stdin is an open pipe, and a background task's stdin is one.

**Proved 23 Dec 2026 (the 10-minute update of localhost hung from 03:08 and Windows skipped every later run):**
Windows' `ssh.exe` hung 2 of 11 times with its input left open and 0 of 11 with `-n`; the command had already finished on
the spare, so keep-alives never see it. Fixed in `~/.claude/scripts`: `spare.ps1` always passes `-n`, and takes
`-MaxSeconds` (exit 124 at the limit) through the new `spare-run-limited.ps1`; `spare-follow-production.ps1` ends a short
read at 60 s, logs it and tries once more. A second cause looked the same: the task ran at priority 7 (below normal), so
with this laptop at 100% processor its ssh had not even opened a connection after 19 s. The task is now priority 5; three
runs took 20 to 35 s at 100%. A re-registered task goes back to 7. Before the change: the `.bak-20261223-pre-time-limit`
copies and `task-phoenix-spare-dev-server-follows.bak-20261223.xml` beside the scripts.

**How to apply:** end any backgrounded command that reaches the spare with `< /dev/null`. Several test FILES in one
spare run (one patch, one folder, ~30 s for 14 files): build the `file|function` list from `tests/run-tests.ts` the way
`spare-test-one.ps1` does and pass it to `spare-test.ps1` as one command with `-MinFreeMb 700`; the ten-test cap in
`spare-test-one.ps1` is per call. Related: [[a-test-assertion-can-narrow-a-table-to-never-for-the-typecheck]].
