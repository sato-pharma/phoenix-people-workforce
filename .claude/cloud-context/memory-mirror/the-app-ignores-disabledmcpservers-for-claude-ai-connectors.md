---
name: the-app-ignores-disabledmcpservers-for-claude-ai-connectors
description: "A claude.ai connector listed in ~/.claude.json projects[...].disabledMcpServers still connects in desktop-app sessions; keep its writes out with a hook (pharos-sql-guard.mjs) or a permissions.deny rule."
metadata:
  node_type: memory
  type: reference
  originSessionId: 2894621e-dbd8-4897-b496-ef3097ab247b
  modified: 2026-12-14T21:04:47.726Z
---

Measured 14 Dec 2026 (deep audit of the Claude setup): the Phoenix project entry in `~/.claude.json` lists
"Supabase PHAROS" (`3dd8ba07-…`, database `ljlrnprrimzvmxrzlwjk` — not Phoenix production or staging) under
`disabledMcpServers`, yet `session_connectors_status` in a Phoenix desktop session showed it **connected with 17
tools**. Its only tools that can write are `execute_sql` and `run_notebook` (it has no `apply_migration`). The
same list does switch off the stdio servers `mailbox` and `ask-gpt` (both "disabled").

**Why:** the desktop app manages claude.ai connectors per account, not from that per-folder list, so the list
reads as protection that is not there.

**How to apply:** never trust `disabledMcpServers` for a claude.ai connector. Since 14 Dec 2026 (owner's "fix
audit items 1 to 8") `~/.claude/hooks/pharos-sql-guard.mjs`, wired in `~/.claude/hooks/dispatch.json`, refuses
in any session under `F:\Phoenix Workforce` a PHAROS `execute_sql` that is not provably read-only and every
`run_notebook`; reads still work, and PHAROS / FTP-Portal sessions elsewhere keep full use (cases: `node
pharos-sql-guard.mjs selftest`). To shut a connector out of a project entirely, a `permissions.deny` rule naming
the tool in that project's settings works too. Check with `mcp__ccd_connectors__session_connectors_status`.
Supabase doors and which project each reaches: AGENTS.md §3 and §8.
