---
name: app-scheduled-tasks-belong-to-the-claude-account
description: "On a switch to another Claude account the app's scheduled tasks vanish (the SKILL.md folders stay); recreate the live ones as \"-2\" copies that read the original file."
metadata:
  node_type: memory
  type: project
  originSessionId: 46d58915-a664-420c-8c59-2d081ee5bddb
  modified: 2026-12-18T03:15:28.590Z
---

The desktop app's scheduled tasks are stored per Claude ACCOUNT, not per machine. On 18 Dec 2026 the owner moved this laptop to a new account: `list_scheduled_tasks` returned none, although 99 folders were still in `~/.claude/scheduled-tasks/`. Everything else carried over, because it lives on the machine: hooks, skills, memory, transcripts, the repo's `.mcp.json` Supabase servers, `gh`, `railway`, the Supabase CLI. The old account's claude.ai Supabase connectors (`b345e47e…`, `3dd8ba07…`, `dcb93efb…`) are not needed, since `.mcp.json` covers them. Claude in Chrome showed no connected browser until the extension was signed in to the new account.

**Why:** a folder with an existing id makes `create_scheduled_task` refuse that id, and copying the prompt would split it into two sources.

**How to apply:** find the live set in the last `list_scheduled_tasks` result from the old account (in the transcripts), then recreate each live task as `<id>-2`, with a prompt that says "Read the original SKILL.md and follow it", on the same cron or fireAt. An earlier switch used `-omar` copies in the same way. Done on 18 Dec 2026: `customer-potential-daily-sheets-2` (09:00 daily), `monthly-snapshot-drop-2` (1st, 10:00), `slowest-hooks-review-2026-12-25-2` (25 Dec, 10:00). Auto mode blocks a recurring one until he says yes in chat.
