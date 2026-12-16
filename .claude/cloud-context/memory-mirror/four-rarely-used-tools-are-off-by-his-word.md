---
name: four-rarely-used-tools-are-off-by-his-word
description: Workflow, ScheduleWakeup, web page publishing (claude-artifacts AND the built-in Artifact tool) and visualize (inline charts) are refused in ~/.claude/settings.json since 15-16 Dec 2026 to save usage - not a fault, never re-enable unasked.
metadata:
  type: feedback
---

On 15 Dec 2026, 23:13 Cairo, the owner approved it in these words: "switch off the four rarely used tools". Four names were added to `permissions.deny` in `~/.claude/settings.json`: `Workflow`, `ScheduleWakeup`, `mcp__claude-artifacts`, `mcp__visualize`. Backup beside it: `settings.json.bak-20261215-pre-tool-trim`.

**Why:** every step re-sends the whole start-up load (about 98k tokens), so a tool nobody uses is paid for on every step. In ten days Workflow and ScheduleWakeup were used 0 times, page publishing in 3 sessions, inline charts in 2. Only NEW sessions get it: a conversation already open keeps its old tool list, even after compacting or being forked (checked 15 Dec, 23:14).

**It backfired for five hours, fixed 16 Dec 2026.** Refusing `mcp__claude-artifacts` made the app load its own built-in `Artifact` tool instead, 19,571 tokens by a billed test, so new sessions started at about 101,700 instead of the 82,000 expected (about 95,000 before). `"Artifact"` is now in the same deny list, the skills for switched-off tools are `off` and 17 rarely used ones `name-only` under `skillOverrides`. The same new session: 77,674 tokens before, 55,740 after. Backup: `settings.json.bak-20261216-pre-light-start`. **After switching any tool off, read the first reply's token count of the next new session: the app may load a replacement.**

**How to apply:** a missing tool here is his decision, not a bug. If he asks for a published web page, an inline chart, a multi-agent workflow or a self-paced loop, tell him it is off and take out that ONE line on his word (page publishing needs both its lines out, and the three `artifact-*` skills back on). Send files with SendUserFile meanwhile. See [[the-next-step-box-must-not-manufacture-the-next-task]].
