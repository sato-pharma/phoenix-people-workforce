---
name: max-plan-is-not-api-credit-phoenix-keys-are-another-login
description: "21 Dec 2026 Anthropic audit — production's TWO keys sit in ONE Console org (e6c91471, so \"backup\" is no backup); spare's key in a second org (5bab84ed); o-gaweesh's Ultra org b01a2960 is unlinked with no keys"
metadata:
  node_type: memory
  type: project
  originSessionId: 81233732-f748-48fd-8cdf-2da2eb485686
  modified: 2026-12-21T02:00:23.368Z
---

21 Dec 2026, 02:25 Cairo: every Anthropic call refused "Your credit balance is too low" — Anthropic's exact text for an
org whose credit is gone. Audited live ~03:00 with `scratchpad/anthropic-probe.mjs`-style probes (GET /v1/models
returns the `anthropic-organization-id` header for free; a refused message costs nothing; print sha256[0:10] only):

| Key | fp | Console org | State |
| --- | --- | --- | --- |
| Railway `ANTHROPIC_API_KEY` (web + worker) | bd1918933d | e6c91471-6d16-49ac-b383-960e87d2c10f | empty |
| Railway `ANTHROPIC_API_KEY_2` (web + worker) | fe79fbb682 | **same e6c91471** | empty |
| laptop `.env.local` | f8b3ab8b21 | same e6c91471 | empty |
| spare `.env.local` (dev server, untraced) | 85b58beeae | 5bab84ed-3903-43e3-8a36-6839ec8503b3 | empty |

🔴 **The "backup Anthropic account" is the same org as the first** — the failover protects nothing until key 2
comes from a different, funded org. Production's Claude use traced in Langfuse 14–21 Dec: ~1,130 calls, Langfuse
prices it $7.34 — Phoenix did not burn $200 in that week; the balance died in a quiet hour (2 calls at 02:00).

A subscription DOES bring API credit (Max $100, Ultra $200 a month, since Oct 2026) but only into the ONE Console
org linked at claude.ai/settings/billing → "API credits" (appears after 7 days on the plan; link cannot be changed;
credit expires each cycle). o-gaweesh@outlook.com is on Ultra since 18 Dec ($20 + $180.02), its Console org
"Phoenix CRM" = b01a2960-466d-8194-8000-06e7df525b0e: $0, no keys, not linked; "API credits" absent on 21 Dec.
Other logins on this machine: oagaweesh@gmail.com (Claude Code), phoenixx.oag@gmail.com (Pro since 11 Dec).

🔴 **READ 21 Dec 04:00 Cairo (his Chrome): e6c91471 = "Omar's Individual Org" = oagaweesh@gmail.com — the login HE
PAYS WITH.** Its Ultra (Mastercard ending 6287; last paid 18 Nov, $167.39) DOES feed e6c91471: invoice history shows
API credit (Ultra) 24 Oct, (Max) 4 Nov, (Ultra) 18 Nov — each expired at cycle end. **18 Dec 17:10 the $228.00
renewal was DECLINED on card 6287 → subscription paused, cancelled after 15 days (~2 Jan)** → no December credit →
Phoenix at $0. Fix = pay that invoice (his act; money never in chat). Production's key is "phoenix-production"
($66.39 used, no expiry); "phoenix-hub-master" (workspace phoenix-hub, expires 27 Dec) is unused — ignore.
claude.ai Settings is blocked to Claude in Chrome by design; platform.claude.com and Gmail (u/2 = oagaweesh) are not.
**The Outlook side (read same night, Outlook account 0 = o-gaweesh@outlook.com):** 18 Dec 03:35 + 03:53 Cairo,
SAME card 6287 — Pro $20.00 then Ultra upgrade $180.02 (period 17 Dec–17 Jan, no VAT line). 13½ h later (17:10) the
Gmail $228 renewal was declined on that card — the Ultra he bought went to the login that does NOT feed Phoenix.
Phoenix's real API use is ~$30/month (Langfuse $7.34/week) — it never needed an Ultra plan to run. Langfuse v2 metrics: `GET cloud.langfuse.com/api/public/v2/metrics?query=…` with
`Authorization: Bearer $LANGFUSE_SECRET_KEY` + `langfuse-project-id: $LANGFUSE_PROJECT_ID` (v1 daily is 410).

**Why:** the alarm reads as two accounts; it is one org, and the Ultra credit lands nowhere Phoenix can use.
**How to apply:** fix = credit on org e6c91471, or a key from another funded org as `ANTHROPIC_API_KEY_2`.
Related: [[openai-credits-exhausted-429-reads-as-rate-limit-2026-08-16]].
