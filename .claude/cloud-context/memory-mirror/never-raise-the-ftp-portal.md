---
name: never-raise-the-ftp-portal
description: "The owner wants the Future Talents (FTP) portal neglected entirely — never check, fix, suggest or mention it"
metadata:
  node_type: memory
  type: feedback
  originSessionId: c5012bc1-201d-45cf-b109-d24ce18cfe8e
  modified: 2026-12-19T17:35:11.456Z
---

Never check, fix, suggest, offer or mention the Future Talents portal (FTP, `F:\FTP 2026\FTP PORTAL`,
Supabase project Future Talents Hub). That includes its Supabase access, its token, its scripts and its
MCP entries, and it covers ideas in the Next step box too.

**Why:** his words, 19 Dec 2026, when I offered to check whether the FTP portal's Supabase tools were
blocked by the production-only token: "Totally neglect FTP. I don't want it at all. Neglect it."

**How to apply:** treat FTP as out of scope everywhere. A finding that touches it is left out of the
reply, not reported. The one exception is a change that would break a shared credential's other users,
such as `SUPABASE_ACCESS_TOKEN` ([[supabase-access-and-prod-token-are-one-token]]): keep the name, and
say nothing about FTP.
