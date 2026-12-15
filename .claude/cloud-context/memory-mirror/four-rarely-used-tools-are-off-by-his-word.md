---
name: four-rarely-used-tools-are-off-by-his-word
description: Workflow, ScheduleWakeup, claude-artifacts (web page publishing) and visualize (inline charts) are refused in ~/.claude/settings.json since 15 Dec 2026 to save weekly usage - not a fault, never re-enable unasked.
metadata:
  type: feedback
---

On 15 Dec 2026, 23:13 Cairo, the owner approved it in these words: "switch off the four rarely used tools". Four names were added to `permissions.deny` in `~/.claude/settings.json`: `Workflow`, `ScheduleWakeup`, `mcp__claude-artifacts`, `mcp__visualize`. Backup beside it: `settings.json.bak-20261215-pre-tool-trim`.

**Why:** every step re-sends the whole start-up load (about 98k tokens), so a tool nobody uses is paid for on every step. In ten days Workflow and ScheduleWakeup were used 0 times, page publishing in 3 sessions, inline charts in 2. Measured: about 13,000 tokens lighter at start (5,909 for the first two in a fresh start, 7,441 for the app's two). Only NEW sessions get it: a conversation already open keeps its old tool list, even after compacting or being forked (checked 15 Dec, 23:14).

**How to apply:** a missing tool here is his decision, not a bug. If he asks for a published web page, an inline chart, a multi-agent workflow or a self-paced loop, tell him it is off and take out that ONE line on his word. Send files with SendUserFile meanwhile. See [[the-next-step-box-must-not-manufacture-the-next-task]].
