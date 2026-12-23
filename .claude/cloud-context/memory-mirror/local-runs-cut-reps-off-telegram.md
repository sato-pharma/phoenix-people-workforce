---
name: local-runs-cut-reps-off-telegram
description: "Telegram \"chat not found\" on a rep whose Telegram works = the send came from a LOCAL Phoenix (test bot), which then marks the rep's live connection failed; counts read 23 Dec 2026"
metadata:
  node_type: memory
  type: project
  originSessionId: 8612f11d-d22f-4f5f-9dd8-270a771e4629
  modified: 2026-12-23T21:38:51.948Z
---

`.env.local` holds the TEST bot's key (`@PhoenixWorkspacePilotBot`) beside PRODUCTION's database. A decision made on a local
Phoenix (localhost:3000, a script) sends the rep's notice through the test bot, Telegram answers "chat not found",
`isPermanentTelegramDeliveryError` says permanent, and `markTelegramConnectionNeedsRelink` marks the rep's LIVE connection
`failed` in production. Every later Telegram is skipped as "not connected" until they press Connect again.

Proof, 23 Dec 2026: the same chat ids got the live bot's messages minutes before and after (AI-0008 on 19 Nov: sent 10:51, dead
10:52, sent 20:41). It is never the rep's doing and never a blocked bot.

Read that day, 86 rep seats filled: 30 reachable, 18 cut this way and still cut, 30 pressed Connect and never finished, 8 never
tried. Of the 18, 6 rows still hold the chat id; the other 12 lost it when they pressed Connect again (before the 6 Dec fix), and
it is in `notification_deliveries.recipient_address` of their last `sent` row.

**Why:** he asked "Check Telegram reach"; I had wrongly told him Nosiba Salah was unreachable: she reconnected on 24 Nov 2026.
**How to apply:** read `telegram_connections` TODAY before saying somebody is unreachable; one old failure proves nothing.
Not fixed when written: the fix and the reconnection of the 18 were put to him that evening. Related:
[[telegram-bot-change-july9-chat-not-found]], [[telegram-connect-links-read-getme-not-the-env-username]].
