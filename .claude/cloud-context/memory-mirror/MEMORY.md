# Memory Index

**Module memory holds everything module-specific** — `.claude/rules/<module>.md` in the repo, loaded when a session works in that module (AGENTS.md §2.2, docs/module-memory.md). This index holds what is true everywhere, plus the inbox. Nothing is trimmed from it any more.

**Hooks only - the FILE is the fact. Rules: `AGENTS.md` §2.2.**
- [ARCHIVE](MEMORY-ARCHIVE.md) - the pre-2026-10-02 archive; every note in it is now filed in a module.

## 🥇 RULE #1 - never trim, never forget
- 🔴 [**`B-10` is the OWNER himself**](b-10-is-the-owner-himself.md) - sole Super Admin, so EVERY `decided_by` is his. Never advise him to "tell B-10" or notify him of his own decisions.
- 🔴 [**Monthly Closing** = the ONLY sales+target truth](sos-monthly-closing-is-the-only-sales-truth.md) - every surface reads ITS sales AND target (targets confirmed 2026-09-27); Weekly excluded; Marketing ROI the ONE exception.
- 🔒 [Head Office is in NEITHER weekly NOR monthly - unmapped is CORRECT](head-office-products-are-not-tracked-weekly-golden-rule.md) - tracked = **CNS · Anti Infective · Pedia** ONLY; HO is **90% of weekly VALUE**. NEVER flag or map it; ALWAYS filter before quoting a number.
- 🔒 [Lacto: family NAMES split; family_code still shared](lacto-advanced-and-basic-share-family-and-family-code.md) - `Lacto Advanced` (Pedia) + `Lacto Basic` (HO); no bare `Lacto`. **Both keep family_code=`LA` DELIBERATELY** - the direct-order basket allow-list; tidying it un-combines the order.
- 🔴 [NEVER add units of different products/concentrations](units-of-different-products-are-never-added.md) - a unit total is valid for ONE product_code only; above that aggregate by **VALUE**. Same for TARGET units.
- 🔴 [Head Office is ABSENT from `phx_monthly_achievement`](head-office-sales-are-absent-from-phx-monthly-achievement.md) - no rows ≠ zero: it rendered real July units as 0. Royanoxicam DOES return (line NULL), Lacto Basic and Satoslim do not. `direct_value` is NOT the sales value; HO has NO price, units only.
- 🔴 Pre-July: [reconcile per customer×product](closing-reconcile-per-customer-product-not-area-pre-july.md)·[CURRENT price + backfill targets](closing-pre-july-revalue-and-backfill-targets-at-phoenix-price.md)
- 🔴 [a price fix RESTATES every published month](a-price-fix-silently-restates-every-published-closing.md) - INTENDED; drift sees VALUE now, price outside the lock. **July AI stays as published (owner).**·🔒 [the matrix can NEVER fit; summary ships BESIDE it](monthly-closing-matrix-cannot-fit.md) - leave the scroll.

## In flight
- 🔴 Email: [NEVER bulk/test sends](never-fire-bulk-emails-ever.md)·[both cuts LIVE](email-inventory-audit-2026-08-13.md) - probation email OFF **except Day 30/60/75 → B-10 ALONE, no CC (since 2026-10-20; `.claude/rules/probation.md`)**·[every automated email ALSO pings his Telegram](every-automated-email-also-mirrors-to-the-admin-telegram.md) - a test send reaches him.

## Owner's rules (don't "fix" back)
- 🥇 [**"do X" = Claude does it ITSELF, from the code**](when-he-says-do-it-claude-does-it-from-the-code.md) - never his Chrome, never click-by-click unless he asks; the app's own `src/lib` function; LEAVE THE RECIPE in the module's rules so the next session doesn't rediscover it (25 Nov).
- 🥇 [**a refusal is NAMED, never "can't find the cause"**](a-refusal-is-named-never-unexplained.md) - which of the 5 guards (Claude Code safety check · delete check · app archive bug · Supabase · his C-hooks), the action, the next move.
- 🔴 [click-by-click asked = HE saves it, Claude never does](never-save-a-production-form-he-asked-steps-for.md) - read production first; never a second save under another name.
- 🔴 [the Next step box is NOT a notepad](the-next-step-box-must-not-manufacture-the-next-task.md) - he SENDS what is in it. Never a task Claude invented; a shipped feature is DONE.
- 🔴 [hand HIM PowerShell, never bash](commands-handed-to-the-owner-must-be-powershell.md) - his Terminal rejects `&&` before anything runs.
- 🔴 [fix means fix - no unrequested work](fix-means-fix-no-unrequested-work.md)
- 🔴 [NEVER approve for the CEO](never-approve-for-the-ceo.md) - he INTERRUPTED his own "approve them both". The work up to the decision is mine; the decision is his.

## Traps that bite any session
- 🔴 **Never re-add a module fact here or to `AGENTS.md`** - it goes in that module's `.claude/rules/<module>.md`; session traps live in §2.1's clusters.


## Inbox — new notes land here
- [the office PC is also the office spare](the-office-pc-is-also-the-office-spare.md) - 6 Dec: set up from the ESD-USB stick (one double-click + Yes); tunnel and spare-test fall over to it in the office; never touch its fingerprint agent.
- [receipt-guides-finance rides in the next direct-orders PR](receipt-guides-finance-rides-in-the-next-direct-orders-pr.md) - owner 5 Dec: merge origin/codex/receipt-guides-finance (0ffa79ede) into the NEXT direct-orders PR, then delete the note.
- [connect the Phoenix Support bot from the code](connect-the-phoenix-support-bot-from-the-code.md) - recipe: read state via railway run, wait for the webhook to answer 403, then connectSupportBot; connected 6 Dec.
- [showing a screen when localhost:3000 is down](showing-a-screen-when-localhost-3000-is-down.md) - laptop off the home Wi-Fi: production in his Chrome (desktop only, viewport pinned) + View as Seat for an office seat's refusal; 375px needs his pane sign-in, a rep's List needs dev-auth; an UNMERGED screen = a fixture page of the real component served for the pane.
- [Desk Buddy — his taskbar pixel pet](desk-buddy-taskbar-pet.md) - 6 Dec: personal app in F:\Desk Buddy (not Phoenix); his face = 4 ChatGPT pictures into look\.
- [remind people in the app from the code](remind-people-in-the-app-from-the-code.md) - createSystemNotification via railway run (in_app + push, idempotencyKey, dry run first); 6 Dec: the 12 Telegram-cut-off people, 12 in-app / 5 push.
- [Satoslim online orders via Easy Orders](satoslim-easy-orders-online-orders.md) - 6 Dec: he chose a Satoslim orders page; first key REJECTED ("not valid"); no list endpoint — backfill by short id + webhook.
- [loading El Ezaby's month from his sheet](loading-el-ezaby-month-from-his-sheet.md) - his monthly picture split over the 12 El Ezaby branches by the October ruling (Cairo half first, Others areas skipped per line); a published+locked line stays out unless he unlocks (Nov 2026: Anti Infective left out).



















Put each new memory note's pointer here, one line. The fold (`node scripts/module-memory/fold.mjs --apply`, three times a day — 09:00, 15:00 and 21:00 Cairo) files it under its module in ONE PR; once that merges, the next fold removes the line.




























