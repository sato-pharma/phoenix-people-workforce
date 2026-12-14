---
name: slow-replies-are-session-count-and-size-not-the-laptop
description: "Slow Claude replies — 12 Dec was the network he was on; 14 Dec was an uncapped Google Drive upload filling the upload line (proved by Drive off: wait 10.7 s to 3.8 s). RAM, hooks and session count were measured and ruled out"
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

**14 Dec 2026 — the deeper cause, fixed in PR 1105 (merged 05:46 Cairo, live 05:51, clean).** Every Phoenix session started at ~97k tokens; 0% of steps ran under 100k; sessions compacted every 4.5 prompts (247 compactions, 157 min frozen, 1–14 Dec). Fixes: module notes moved to `.claude/module-notes/` (read on demand; `.claude/rules` 2.59→1.80 MB); multi-line `node -e '…'` bodies no longer trigger trap/module injections (`harness-text.mjs`); AGENTS.md ↔ global CLAUDE.md deduplicated; start-up TASK RULES 3.2→1.2 KB. To judge it, compare compactions per prompt and the share of steps above 200k before/after 14 Dec.

## 14 Dec 2026 — the COMMANDS themselves (his words: "the working itself, the commands, the code work is so slow")
Measured, all sessions 1–14 Dec:
- **Edit with no matching allow rule waits on the auto-mode safety check**: 2.2 s median, 8.5 s p90, up to 59 s
  (383 edits into F:\SOS-wt-* since 11 Dec). Edits a rule allows: 0.36 s. Since Claude Code 2.1.345 (11 Dec) even
  edits inside the session's own folder went 0.53 → 2.3 s. Allow rules are HIS to add (Claude may not loosen its
  own safety checks); open SOS/AEGIS work in its own folder, not from Phoenix.
- Shell snapshot: 98 KB, 146 functions (Git prompt/completion), PATH 67 folders. Trimmed by a CLAUDECODE-only block in
  `~/.bashrc` (his approval, 14 Dec; backup `.bashrc.bak-20261214-pre-lean`) to 3.8 KB, 2 functions, 48 folders.
  CLEAN re-measure: load 66 → 52 ms (bare bash 51 ms) — a SMALL win; the first reading (0.45–0.70 s) was taken under load.
  A trivial Bash call still costs ~0.5 s end to end: hooks (~0.2 s, parallel) plus Claude Code itself.
- **npx adds 1.3–1.7 s a call** (5–10 s for a tool the project lacks, e.g. tsx); rule added to ~/.claude/CLAUDE.md.
- **Disks full**: C: 2.1 GB free of 293 (100%), F: 1.5 GB of 42 (97%), D: 4.4 GB, E: 5.3 GB. Cold read of 3,488
  files 3.6 s vs 0.76 s warm. Paging file is a fixed 64 GB on C:, so paging itself is not blocked.
- Hooks are NOT it: each 0.07–0.25 s, run in parallel. Bash calls in one message run one after another (~0.8 s each).

## 14 Dec 2026 ~12:15 Cairo — the ROOT cause: the NETWORK the laptop is on (his words: "find the fucken root root cause")
Every model step 8–14 Dec was split into client gap, request to first block, first block to done, and tool run:
- The client gap before a request is 0.1–0.2 s on every day, and tools are steady, so the app and the laptop are not the cause. Model time is 70% of the wall clock.
- Same model, effort, app build, context (100–200k) and output size, joined to the Wi-Fi history (WLAN-AutoConfig 8001/8003), median wait for the first block by network:
  - cable or "605": 2.3–3.4 s
  - iPhone hotspot: 2.7–2.9 s
  - WE05FB65_EXT: 2.9 s on 13 Dec, 5.8 s on 14 Dec
  - Orange-DrAnwarGawish: 5.4 s
  - toka_EXT: 6.3 s (all of 12 Dec, the "slow day")
  - WE05FB65 direct: 23.1 s (14 Dec 10:08–10:38)
- With only ONE of his requests in flight: 11 Dec 2.7 s, 12 Dec 5.9 s, 13 Dec 2.5 s. Session count does not explain the days.
- 14 Dec specifically: Google Drive for desktop (installed 01:49 that day, no bandwidth cap) was uploading his archives at 13.7 Mbps, with 17% ping loss to 1.1.1.1 and 116 ms. The app logged "Connection dropped (ECONNRESET)" 26 times in the 10:00 hour, when he also switched router and extender by hand twice. 8 Dec had 153 drops and 26 Wi-Fi disconnects.
- Also found: the primary checkout was 134 commits behind origin/main (HEAD 6 Dec), so PR 1105's lighter session start never reached sessions opened there. Nine sessions started after it merged still began at 97–113k tokens.

**How to apply:** on the next "it's slow", FIRST run `netsh wlan show interfaces`, ping 1.1.1.1 x30 for loss, and read the adapter's upload rate. Then join the waits to the network: scripts `where-time-goes.mjs`, `why-wait-swings.mjs` and `by-network.mjs` are in session 7e92d1f7's scratchpad. Only after that look at effort and context.

## 14 Dec 2026, 12:14 — the proof (Drive quit from its tray menu, measured before and after)

- He quit Google Drive from the tray at 12:14:15 (its log: `Quit initiated from … OnTaskbarMenuPressed`), then chose "Cap it at 4 Mbps".
- Line, Drive ON → OFF: ping 1.1.1.1 lost 5 of 30 → 0 of 30; median 116 ms → 49 ms; Ethernet upload 13.7 Mbps → 0.7 Mbps.
- Reply wait, every main step with 60k+ context (all sessions): 11:00–12:14 median 10.7 s, p90 40.3 s, 128 of 238 over 10 s → 12:14–12:20 median 3.8 s, p90 11.5 s, 4 of 31 over 10 s.
- **Root cause of the 14 Dec slowness: an uncapped Google Drive upload filling the line's ~13 Mbps upload, so requests to the model were dropped and retried.** Not the app, not RAM, not session count.
- Cap set 12:18: `HKCU\Software\Google\DriveFS` `BandwidthTxKBPS` = 500 (DWORD, KB/s, ≈ 4 Mbps), written from the Terminal panel (a write from the app's own shell lands in a private copy). PROVEN honoured 12:26: Drive restarted with it, upload 4.5 Mbps (was 13.7), ping 40 of 40 at 59 ms, reply wait median 3.4 s (24 steps). If Drive ignores it, the same limit is in Drive's own Preferences → gear → Bandwidth settings.
- Drive being off breaks the cleanup session's jobs that write to `I:\My Drive` (`video_from_spare.py` gives up after 10 failed batches).

**How to apply (added):** when replies are slow, read `Get-Process GoogleDriveFS` and the adapter's upload rate BEFORE anything else; an upload near the line's ceiling plus ping loss is the answer. Never start a big Drive upload without the cap in place.
- Restarting Drive moved its drive letter: it came back as H: (G: is now the external hard drive), and every cleanup job writing to `I:\My Drive` failed. Fixed 12:27 with `subst I: H:\` (gone at the next sign-out) plus `HKCU\Software\Google\DriveFS` `DefaultMountPoint` = `I` so the next Drive start lands on I: itself.
