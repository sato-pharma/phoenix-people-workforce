---
name: remind-people-in-the-app-from-the-code
description: "Recipe — send named people an in-app + phone notice through the app's own createSystemNotification from production (railway run), dry run first; first used 6 Dec 2026 for the 12 people the Connect bug cut off from Telegram"
metadata:
  node_type: memory
  type: reference
  originSessionId: 767bf08d-059e-4182-bc6d-b2da5e71c559
  modified: 2026-12-06T14:14:20.873Z
---

**"Remind X in the app"** = one notice per person through `createSystemNotification` (`src/lib/notifications/system.ts`), never a hand INSERT ([[when-he-says-do-it-claude-does-it-from-the-code]]).

- **Run from production's env, so push actually goes out:** from the primary checkout,
  `railway run --service phoenix-people-workforce --environment production node --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs <script> [--apply]`.
  The script imports `file:///F:/Phoenix%20Workforce/phoenix-workforce/src/lib/notifications/system.ts` (and `supabase/server.ts` for the re-read). A plain local run writes the in-app row but says "OneSignal is not configured" for push.
- **Input:** `recipientHrId` (canonical upper case), `channels: ["in_app", "push"]` (never email or Telegram unless he says), `module: "system"`, `category: "system"` (registered in `notification-bell-categories.ts`), `actionUrl: "/employee-portals/profile"` for anything in Notification Settings, and `metadata.idempotencyKey` = `<event>:<day>:<hrId>` so a re-run cannot send twice.
- **Dry run first**: re-read who still qualifies inside the script and skip anyone who no longer does; `--apply` only after.
- Push is sent INLINE (awaited), so `process.exit` at the end loses nothing. `push:skipped (No active push subscription)` = that person never allowed phone notices; the in-app bell still has it.
- Harmless noise: `notification_policy_default_used` (explicit channels and recipient override the default) and Windows' `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)` at exit.
- **Proof:** `notification_events` by `event_type`, joined to `notification_deliveries` on `notification_event_id` (not `event_id`): notices, people, in_app/push sent, and 0 email/telegram rows.

**First use, 6 Dec 2026 16:12 Cairo:** event `telegram_reconnect_reminder` to the 12 people PR 963's bug had cut off (CEO and SFE Manager included); 12 in-app, 5 push, 7 with no push subscription.
