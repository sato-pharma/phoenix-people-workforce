---
name: slow-replies-are-session-count-and-size-not-the-laptop
description: "13 Dec 2026 audit — Claude replies got 2x slower on 12 Dec because of how many sessions ran at once and how big they were; the laptop's RAM and the hooks were measured and ruled out"
metadata:
  node_type: memory
  type: project
  originSessionId: 881e9d2f-2b08-486a-bb4b-41a26b58aec7
  modified: 2026-12-12T23:43:09.233Z
---

Audit of "Claude Code desktop is slow", 13 Dec 2026 01:30–02:00 Cairo, measured from every transcript in `~/.claude/projects` (scripts kept in that session's scratchpad: `turn-timing.mjs`, `ctx-day.mjs`, `ctx-hour.mjs`).

- Model wait (tool result → next reply) at equal context 100k–200k: 11 Dec median 3.0 s, 12 Dec 6.6 s. 12 Dec had 52 Phoenix sessions, up to 11 answering in one hour.
- Model wait by sessions answering in that hour: 1–3 → 4.0 s, 4–6 → 5.4 s, 7–9 → 6.1 s, 10+ → 7.5 s.
- Model wait by context: under 100k 3.8 s, 100–200k 5.3 s, 200–300k 7.3 s. Every Phoenix session STARTS at ~98k tokens (other folders ~72k), flat since September, so the start size is not what changed.
- Ruled out with numbers: free RAM on 11 and 12 Dec was the same (3.4–3.9 GB average, same page-ins). Hooks cost ~0.2 s per tool call. App git checks average 0.28 s. API errors on 11–12 Dec were 7 and 17, so the server was not failing.
- Caveat: the busy hours on 12 Dec (14–16 h Cairo) are also US morning, so account-wide throughput and global load cannot be told apart from here.
- App-side, separate: the app stacks up window processes and never frees them (13 renderers, 4.8 GB after 10 h). It writes `claude_desktop_config.json` (75 KB) ~230 times an hour, and it retries `git status` on three dead `E:\FTP-Portal` worktrees.

- His decisions, 13 Dec ~02:00 Cairo: "Warn at 5 sessions" (cloud-first-router now fires at 5). For compacting at 200k instead of 300k, he said "Keep 300k", so never propose a smaller compaction window again.

**Why:** the next "it's slow" report should start from these baselines, not from RAM.
**How to apply:** rerun the scripts for the new day and compare at equal context and equal session count before blaming the machine. See [[claude-code-effort-max-got-slow-xhigh-is-the-balance]].

**14 Dec 2026 ~05:15 Cairo — the real cause that night was EFFORT, not sessions.** 53 of 84 prompts ran at xhigh (13 Dec: 10 of 235). Whole reply median: xhigh 388–721 s vs high 132–266 s; xhigh = ~2x the steps, ~3x output tokens per step, 2x first-response time. Six sessions flipped high→xhigh at 23:41–23:49 on 13 Dec. Hooks (~0.3 s), quick tools (~0.2 s) and the Claude Code build (2.1.345 since 11 Dec) were unchanged. On his pick "All 6 to High", they were set back with `set_session_effort`. Next "it's slow": run the per-session effort check FIRST (last `output_config.effort` in each `api-request` line of today's transcripts). He said: don't answer slowness with "concurrent sessions".
