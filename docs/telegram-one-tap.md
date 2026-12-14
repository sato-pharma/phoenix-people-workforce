# Telegram one-tap approvals

Owner, 14 December 2026: "build Telegram one-tap approve and reject for leave and excuses and phx crm approvals".
The bot is production's `@sato_pharma_hr_bot` (`TELEGRAM_BOT_USERNAME`).

## What the person sees

1. The request arrives from the bot with **✅ Approve** and **❌ Reject** (plans: **↩️ Return**; off-plan visits,
   plan edits and list requests: **❌ Refuse**) above the usual link to the request.
2. **Approve** is one tap. The buttons become one link, "✅ Approved by you · 22:41" (Cairo time), to the request.
3. **Reject** asks for the reason in a reply ("The employee reads it" / "The rep reads it"). Nothing is decided until
   the reply arrives; the reply decides with that reason, and the original message turns to "❌ Rejected by you".
4. Anything the module refuses — an earlier leave still waiting, already decided, not his step, a plan sent again —
   is shown in the module's own words, and nothing changes.

## Which notices carry the buttons

Only the copy of the person whose step it is:

| Module | Notice | Decided by |
| --- | --- | --- |
| Leave | submit (`copy.status === "Action required"`), next manager step | `decideVacationRequest` (never `override`) |
| Excuse | submitted / resubmitted, to the manager | `decideExcuseRequestAsManager` |
| Phoenix CRM weekly plan | `plan_waiting` (signed over the version sent) | `transitionPlan` approve / return |
| Phoenix CRM monthly plan | `monthly_plan_waiting` (signed over the version sent) | `decideMonthlyPlan` approve / return |
| Phoenix CRM off-plan visit | `unplanned_visit_waiting`, both steps | `decideUnplannedVisit` (live version) |
| Phoenix CRM plan edit | the `next` recipients only; the other managers get the same notice under `${key}:fyi` | `decidePlanEdit` (live version) |
| Phoenix CRM list request | `grade` / `drop` / `restore` waiting — never `add` (it needs grade and potential) | `decideListRequest` |

Never: expenses, outstation, direct orders (money is never decided in chat), a generic or payroll notice, the test world,
or a rep.

## Security

- `callback_data` (≤ 64 bytes): `1` + kind + action + the request UUID in 22 characters + expiry day (14 days) +
  plan version + a 16-character HMAC-SHA256 over kind, action, request, expiry, version and the APPROVER's HR ID,
  keyed from `PHOENIX_AUTH_SECRET`. The approver is not in the button.
- A press counts only in a private chat whose own person pressed. The webhook tries every HR ID connected to that
  chat (`telegram_connections`, status `connected`) and keeps the one whose signature verifies; a forwarded button
  verifies against nobody.
- The decision runs as that person's active, non-test account with `source: "session"` (module locks apply; never
  `"system"`), and `rememberRequestActor` names them in the history logs.
- The reason prompt's link (`#phx1t=<token>~<message>`) carries a re-signed `x` token; an Approve token pasted into a
  link is refused.
- The webhook always answers 200 to a press, so Telegram never re-sends a decision.

## The webhook registration

The webhook was registered for `message` and `edited_message` only. `ensureTelegramCallbackUpdates()` (in
`src/lib/notifications/telegram.ts`) runs on the first one-tap send of each process: when the registered address is
THIS server's own `/api/integrations/telegram/webhook`, it re-registers with `callback_query` added, keeping the same
address and secret and dropping no pending update. A server never re-keys a webhook another server owns.
`provisionTelegramBot` (the admin page) registers all three.

## Code

`src/lib/notifications/telegram-one-tap/` — `token.ts` (pure), `handle.ts` (the rules, every read injected),
`server.ts` (live reads and the seven decision calls); `app/api/integrations/telegram/webhook/route.ts`;
`src/lib/notifications/system.ts` (`telegram.oneTap`, `oneTapForRecipient`, carried into the deferred and retry
payloads). Tests: `tests/telegram-one-tap.test.ts`.
