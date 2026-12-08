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

**How to apply:** end any backgrounded command that reaches the spare with `< /dev/null`. Several test FILES in one
spare run (one patch, one folder, ~30 s for 14 files): build the `file|function` list from `tests/run-tests.ts` the way
`spare-test-one.ps1` does and pass it to `spare-test.ps1` as one command with `-MinFreeMb 700`; the ten-test cap in
`spare-test-one.ps1` is per call. Related: [[a-test-assertion-can-narrow-a-table-to-never-for-the-typecheck]].
