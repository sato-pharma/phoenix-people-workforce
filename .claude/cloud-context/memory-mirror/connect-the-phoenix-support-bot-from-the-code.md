---
name: connect-the-phoenix-support-bot-from-the-code
description: "Recipe — check and connect the Phoenix Support Telegram bot on production from the code, with no browser; done 6 Dec 2026"
metadata:
  node_type: memory
  type: project
  originSessionId: 46e50b73-bf81-4739-abe4-4ab96673af4a
  modified: 2026-12-06T07:14:05.932Z
---

The Phoenix Support bot (@PhoenixSupportSatoBot, its own key `TELEGRAM_SUPPORT_BOT_TOKEN` on Railway service
`phoenix-people-workforce` only) was connected to production on 6 Dec 2026 ~08:52 Cairo, on the owner's
"Connect it now". "Who sees the Get help button" was still "Nobody yet" at that time.

**Recipe (no browser, no Super Admin cookie):**
- **Read the state:** `railway run --service phoenix-people-workforce --environment production node --experimental-strip-types <script>`
  where the script imports `src/lib/support-bot/telegram-api.ts` by absolute file URL (it imports only `crypto`)
  and calls `supportBotToken()`, `resolveSupportBotUsername()`, `getSupportBotWebhookStatus()`. Print no token.
- **Does the LIVE container have the key?** `railway run` reads Railway's variables, not the running container.
  POST `{}` with no secret header to `https://phoenix-hr.satopharma.com/api/integrations/telegram-support/webhook`:
  **500 `support_bot_not_configured`** = the running container has no key yet (redeploy still building);
  **403** = it has the key. Wait for 403 before connecting.
- **Connect:** call `connectSupportBot({ hrId: "B-10", loginId: null })` from `src/lib/support-bot/admin.ts` —
  the same function as the screen's "Connect the bot" (setWebhook, menu, description, plus the `audit_logs` row
  `entity_type='support_bot_settings'`). It needs the `@/` alias loader, so spawn node with
  `cwd` = a worktree whose `src/lib/support-bot` is clean and on production's code, and
  `--experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs`.
  `railway run` must itself start from the primary (worktrees are not Railway-linked) and it passes the command
  through cmd.exe, so keep its arguments free of spaces and `|` — put the logic in a script in the scratchpad.
- **Who sees Get help (the dial: off / one team / everyone — never several teams):** read with
  `loadSupportAudienceView()` and save with `saveSupportAudienceByOwner({ actor: { hrId: "B-10", loginId: null }, mode, teamSeatId })`
  from `src/lib/support-bot/audience.ts`, same launcher. The owner chose **"Every rep"** on 6 Dec 2026 at 09:13 Cairo
  (asked for one team, answered "all", then picked Every rep: 21 teams, 88 reps). The live server caches the dial
  for one minute. The button never shows to a dev-auth, test-persona or seat-view session, so only a real rep's
  own sign-in can show it — it cannot be screenshotted through dev-auth.
- **The bot's photo** is the Phoenix mark on a warm ground with an orange SUPPORT band (the notification bot is
  the same mark on black). Only BotFather sets a photo (`/setuserpic`); no API does.

**Why:** the owner's golden rule [[when-he-says-do-it-claude-does-it-from-the-code]] — leave the recipe.
**How to apply:** after a restore or a key change, run the read, wait for 403, then connect; never press through the screen.
