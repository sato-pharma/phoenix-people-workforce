---
name: a-monday-telegram-counts-mains-build-retries
description: "Every Monday 09:00 Cairo a laptop task sends the owner's Telegram the past week's count of main's CI build retries, with the heartbeat's last reading before each cut."
metadata:
  node_type: memory
  type: project
  originSessionId: cebdb99b-58ba-4777-a8f6-89bf235db3d5
  modified: 2026-12-18T11:42:53.802Z
---

Owner, 18 Dec 2026: "count main's build retries every Monday". Windows task **"Phoenix main build retries - Weekly"** (Monday 09:00, `conhost.exe --headless`, starts late if the laptop was off) runs `~/.claude/scripts/main-build-retries-weekly.mjs`. It reads every ci.yml push run on main for the 7 full Cairo days before through `gh`. Each `validate` attempt's Build step lands in one group: first time, retried (≥10 min, success), hung twice (≥20 min, failure), real error, or cancelled. For each retry it quotes the last `build heartbeat` line before ci.yml's "the build stopped after 10 minutes" warning. It sends one message through the bot in the primary's `.env.local`, to his chat found the way `admin-telegram-mirror.ts` finds it.

**Why:** 4 of 172 main builds stalled from 14 to 18 Dec with no log. PR 1269 added the 10-minute cut and one retry; PR 1271 added the per-minute heartbeat. This report shows whether the stalls are fading.

**How to apply:** a reading that fails still sends "NO REPORT", so a silent Monday means the task never ran (read `~/.claude/scripts/main-build-retries.log`). `--dry-run` prints without sending; `--until-now` ends the window now; `--selftest` checks the heartbeat parser. Last week's counts are kept in `main-build-retries.state.json` for the "week before" line. The build itself: the engineering rule "THE CI BUILD IS TWO PROCESSES" in `.claude/rules/engineering.md`.
