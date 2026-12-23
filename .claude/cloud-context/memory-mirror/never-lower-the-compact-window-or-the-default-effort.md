---
name: never-lower-the-compact-window-or-the-default-effort
description: "The chat limit (autoCompactWindow) is 600000 since 23 Dec 2026, his word (was 333000, 400000 before that); never lower it as a speed fix: small windows make chats forget. A change reaches running chats at once (measured 23 Dec 2026)."
metadata:
  node_type: memory
  type: feedback
  originSessionId: a4522148-cf2e-4572-8b87-ea8d8d1ae801
  modified: 2026-12-23T06:51:17.739Z
---

**Now (23 Dec 2026, his "Apply both"):** `autoCompactWindow` and `CLAUDE_CODE_AUTO_COMPACT_WINDOW` are **600000** in
`~/.claude/settings.json`, and both `cleanupPeriodDays` keys are **14** (were 7). Never lower any of them unasked.
`effortLevel` in that file is `medium` since 12 Nov ([[sessions-run-at-medium-effort-for-speed]]) and does not steer
desktop chats; the app's picker does.

**Why 600000:** he said "models dont think and cannot remember anything" and that replies come too fast. Measured that morning:
- 227 compactions in 17 chats between midnight and 08:28 (13 per chat; 2 to 7 on most days of the two weeks before). The
  worst two (WhatsApp hiring, AEGIS reassessment) were cut every 8 to 10 minutes.
- A chat held about 112,000 tokens of rules, tools and skills right after a compaction, so at 333000 (which compacts near
  300,000) only about 190,000 were left for the work. Only about 10,000 characters of the conversation survive each one.
- Thinking had NOT dropped: Opus 5.6 at extra high wrote about 808 hidden thinking tokens per step against 563 on Opus 5.5.
  That is an amount, not a quality.
- The cost he accepted: more usage per reply, maybe slower ones. The model's own ceiling is 1M.

**Earlier, the same complaint:** on 23 Oct 2026 a performance audit lowered the window to 200000. Compaction went from 3.1
to 22.7 an hour and he said the sessions became "very cold" and "the memory is fading". 31 Oct: he set 333000.

🔴 **A change NOW reaches chats already running, no relaunch** (Claude Code 2.1.355, measured 23 Dec 2026). Saved at 08:45
Cairo; a chat started at 08:38 read 600000 in its own environment within a minute, and two open chats then ran to 331,895
and 319,824 tokens uncut, where every earlier cut had come by about 318,000. This replaces the 23 Oct finding, when chats
launched before the fix kept the small window for hours. Not yet seen: a cut near 567,000, the expected new point.
Proof for next time: `preTokens` of `compact_boundary` rows.

Not a cause, 23 Oct: the model picker. He picks model and effort per chat and his pick always wins; never switch them.

**How to apply:**
- "It forgets" or "acts like the first time" = count compactions first (`~/.claude/logs/compact-summary-length.jsonl`),
  then the standing load; never start from the notes folder, which was whole both times.
- To make Claude faster or leaner, never touch the window. Shrink what stands in the context instead (unused
  connectors, skills), or start a new chat per task.
- `slow-audit.mjs --transcripts` gives the before and after.
