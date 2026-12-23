---
name: supabase-access-and-prod-token-are-one-token
description: "SUPABASE_ACCESS_TOKEN and SUPABASE_PROD_TOKEN are one Supabase token under two names, scoped to PRODUCTION only since Dec 2026; staging's MCP server reads its own SUPABASE_STAGING_TOKEN since 19 Dec 2026"
metadata:
  node_type: memory
  type: project
  originSessionId: c5012bc1-201d-45cf-b109-d24ce18cfe8e
  modified: 2026-12-20T08:41:37.055Z
---

`SUPABASE_ACCESS_TOKEN` and `SUPABASE_PROD_TOKEN` in `HKCU:\Environment` hold the **same
value** (identical, re-checked 19 Dec 2026): one Supabase access token wearing two names.

🔴 **That token is SCOPED to production only** (found 19 Dec 2026). `GET /v1/profile` answers "This
endpoint requires a user-scoped access token", `GET /v1/projects` returns only Phoenix HR
(`ozucdzovmcqvepbozvqf`), and staging (`cifwmndunmlxjhyjugxa`) answers 403. Every staging MCP call was
refused from 13 Dec (the last that worked were on 6–7 Dec). Before December the token saw all three
projects (the AGENTS.md §3 table).

**The owner's decision, 19 Dec 2026: staging gets its OWN token, and production's stays exactly as it
is.** `.mcp.json` (PR 1343): `supabase-staging` → `Bearer ${SUPABASE_STAGING_TOKEN}`,
`supabase-production` → `Bearer ${SUPABASE_PROD_TOKEN}`. He creates the staging token in his Supabase
account and saves it as the Windows user variable `SUPABASE_STAGING_TOKEN` himself. A session started
after the app restarts picks it up.

✅ **Saved and proven 19 Dec 2026, 19:5x Cairo:** a 44-character scoped token, Phoenix-HR-Staging
only (Database and Migrations Read-write; Project Settings, Logs, Advisors and Edge Functions Read). A
staging SQL read answered 201 with 687 public tables, the advisors read 200, and production and
`/v1/projects` 403. 🔴 His first attempt saved nothing: copying the clipboard command OVERWROTE the
token in his clipboard. Use a hidden `Read-Host -AsSecureString` prompt run in his Terminal tab,
never a clipboard read.

🔴 **"JWT could not be decoded" from `supabase-staging` = the APP is older than the token** (20 Dec 2026):
the Claude app started 19 Dec 18:28, before the 19:5x save, so every session it spawns has an EMPTY
`SUPABASE_STAGING_TOKEN` and sends `Bearer ` with nothing after it. The saved token was fine (HTTP 201
on a staging read the same night). Fix = he quits and reopens the app once (never Claude's act);
meanwhile staging migrations go through `scripts/apply-sql-file.mjs <file> staging`
(`PHOENIX_STAGING_DATABASE_URL`, needs no token). Diagnose with `${#SUPABASE_STAGING_TOKEN}` (0 =
this case) beside the HKCU value's length — never print either.

Where each name is load-bearing:

- `F:\Phoenix Workforce\phoenix-workforce\.mcp.json`: `SUPABASE_PROD_TOKEN` (production),
  `SUPABASE_STAGING_TOKEN` (staging).
- `F:\FTP 2026\FTP PORTAL\.mcp.json`, that repo's `scripts/prod-query.mjs` /
  `area-normalization-check.mjs`, and three project entries in `~/.claude.json` →
  `${SUPABASE_ACCESS_TOKEN}`. 🔴 Never check or raise the FTP side: the owner wants FTP neglected
  entirely ([[never-raise-the-ftp-portal]]).

**Why:** the expansion reads the *process* environment, so a tidy-up that deletes any of these names
from the Windows user environment silently kills that MCP server at the next app start. The two
identical names look like a duplicate, which makes deleting "the redundant one" the natural mistake.

**How to apply:** never remove any of the names, and never point staging back at the production
token. Rotating the production token means replacing **both** of its names plus the FTP Portal's own
copies. Every running session keeps the old value until it restarts. Encrypted copies of the five
credentials from 17 Sep 2026 live in `~\.secrets\windows-user-env-credentials-2026-09-17.dpapi.json`
(DPAPI). 🔴 Auto mode refuses a session decrypting them ("Unauthorized Access", 19 Dec 2026), so never
plan on that route.
