---
name: max-plan-is-not-api-credit-phoenix-keys-are-another-login
description: "21 Dec 2026 Anthropic audit — production's TWO keys sit in ONE Console org (e6c91471, so \"backup\" is no backup); spare's key in a second org (5bab84ed); o-gaweesh's Ultra org b01a2960 is unlinked with no keys"
metadata:
  node_type: memory
  type: project
  originSessionId: 81233732-f748-48fd-8cdf-2da2eb485686
  modified: 2026-12-21T09:00:04.654Z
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
Phoenix's real API use is ~$55–60/month (Console: org used $49.45 of the 4 Nov $100, $57.05 of the 18 Nov $146.84;
key "phoenix-production" $66.39 since 18 Nov) — NOT the ~$30 Langfuse implies; it never needed an Ultra plan to run.
**Why he believed Outlook should get $200 at once (deep audit 21 Dec 04:15):** the Gmail plan was LINKED once (first
"$200 USD in API credits was added" email 24 Oct); after that every payment fed e6c91471 — even a brand-new Max
started 4 Nov after Ultra was cancelled got $100 the same day. Outlook is a NEW account (first mail 11 Dec "Your 7
days of free Pro start now", guest pass), never linked, Ultra from 18 Dec 03:35 Cairo → the section can appear
~25 Dec 03:35 Cairo (docs: "Subscribers who aren't eligible don't see API credits in their settings page"). Live
probe 04:15: e6c91471 still "credit balance is too low". Langfuse v2 metrics: `GET cloud.langfuse.com/api/public/v2/metrics?query=…` with
`Authorization: Bearer $LANGFUSE_SECRET_KEY` + `langfuse-project-id: $LANGFUSE_PROJECT_ID` (v1 daily is 410).

**Satoslim's own key (21 Dec, PR 1396, merged 04:24 Cairo, live as 110efb891):** `ANTHROPIC_API_KEY_SATOSLIM`, a
personal `sk-ant-usr-` key from org b01a2960 "Phoenix CRM" (o-gaweesh@outlook.com), fp c0daebbcd8, on BOTH Railway
services. It answered at 04:20 (so that org had credit by then); Langfuse tag `anthropic_satoslim` shows its first
real answer after the deploy. Only Satoslim WhatsApp may spend it (his words: "only in satoslim replies"). At 10:58
every OTHER feature (CRM visit comments, weekly sales verify, the daily board summary) still failed on e6c91471.

**Why:** the alarm reads as two accounts; it is one org, and the Ultra credit lands nowhere Phoenix can use.
**How to apply:** fix = credit on org e6c91471, or a key from another funded org as `ANTHROPIC_API_KEY_2`.
Related: [[openai-credits-exhausted-429-reads-as-rate-limit-2026-08-16]].
