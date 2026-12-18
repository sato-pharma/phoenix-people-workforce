---
name: a-new-claude-account-starts-sessions-on-extra-high
description: "Why the desktop app crawled right after the 18 Dec 2026 account switch: the new account had no saved picker defaults, so new sessions fell back to Extra high (turn median 267 s vs 23-42 s on High). Fixed per session with set_session_effort on his OK; the new-session default stays his one click in the picker"
metadata:
  node_type: memory
  type: project
  originSessionId: c43f28d3-52a2-4e36-a5de-090fb3a86663
  modified: 2026-12-18T03:44:01.440Z
---

Measured 2026-12-18 05:45 Cairo from `~/.claude/relay/usage/*.ndjson` (one file per account; `e` = effort, `n` = model calls, `t0`/`t` = turn start/end ms).

- Old account `87292b52…`: every Opus 5.5 turn since 17 Dec ran at **High**. Turn median was 23-42 s, at 4-8 s per model step.
- The new account `be7b4023…` arrived about 05:03 on 18 Dec. 11 of its first 17 turns ran at **Extra high**: turn median **267 s**, 15 steps, 19 s per step and about 1,120 output tokens per step, against about 500 on High.
- The machine was ruled out at the same time: 6 GB free, CPU 18%, on the charger, and the app watch showed no stuck folder watch.

**Where the default lives:** `%LOCALAPPDATA%\Claude-Data\claude_pzs8sxrjxfjjc\ccd-session-presets.json`, keyed by account in `byAccount`.
- The old account had `builtIns.local.settings.effort = "high"`.
- The new account's entry was empty, so new sessions used the app-wide `"ccd-effort-level": "xhigh"` in `claude_desktop_config.json` (line ~187).
- `%APPDATA%\Claude` now holds only a `.user-data-left…` marker: the app's data moved to `Claude-Data` on 17 Dec.
- The app rewrites both files while it runs, so never hand-edit them.

**How to apply:**
- After any account switch, read `get_session` effort on every open session first.
- `set_session_effort` on OTHER sessions is refused by the auto-mode safety check unless he has said yes in chat. Ask with AskUserQuestion, then retry. `self` works once he has asked for it.
- The default for new sessions is set by his own click: pick High once in a new session's picker.

Related: [[claude-code-effort-max-got-slow-xhigh-is-the-balance]] · [[app-scheduled-tasks-belong-to-the-claude-account]] · [[slowness-audits-compare-before-and-after]]
