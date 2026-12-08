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
- [trusted-point list recipe rides in the next Phoenix CRM PR](trusted-point-list-recipe-rides-in-the-next-phoenix-crm-pr.md) - 7 Dec: merge origin/codex/yara-trusted-point (bea0f0eb5, docs only) into the NEXT Phoenix CRM PR, then delete the note.
- [spare-wifi-switch moves the home spare to this network](spare-wifi-switch-moves-the-home-spare-to-this-network.md) - 7 Dec: "connect the spare to this network" = `& ~/.claude/scripts/spare-wifi-switch.ps1`; the laptop's internet drops ~1 min.
- [Satoslim on Meta: the ad accounts and the approved fix plan](satoslim-meta-ad-accounts-and-fix-plan.md) - 7 Dec: keep "Satoslim new" only; stages 1–3 done (store fixed, rulebook made), stage 4 = business details and verification; Easy Orders editing recipe, backups, Ads Manager traps.
- [Phoenix Support: label-step wording is measured before AND after, repeated](label-step-wording-is-measured-before-and-after-repeated.md) - 7 Dec (PR 988): 3+ runs of the 40 questions each side; intent-line examples reshuffle unrelated questions; page-right/topic-wrong needs a desk rule he has not decided.
- [Phoenix Support: live test on production from the code](live-test-phoenix-support-from-the-code.md) - 8 Dec: close handed-over tickets first (72-hour follow-up trap), POST a Telegram-shaped update with a NEGATIVE update_id; finding: a refused or timed-out reply is never retried.
- [Satoslim order form: governorate then area runs from Tag Manager](satoslim-order-form-governorate-then-area-runs-from-tag-manager.md) - 8 Dec: GTM-WVTTK3G5 splits Easy Orders' one 317-entry list; never rename entries away from "المحافظة (المنطقة)"; undo = empty the #/ga field.
- [slow network at home = the sessions filling the ~1 Mbit upload](slow-network-is-the-sessions-filling-the-home-upload.md) - 7 Dec: Orange-DrAnwarGawish carries ~120 KB/s up, Claude Code sent 164 MB in 20 min; the 2-minute proof; he DECLINED the upload cap.
- [a backgrounded spare run hangs on ssh without `< /dev/null`](a-backgrounded-spare-run-hangs-on-ssh-without-dev-null.md) - 8 Dec: 6 minutes on an instant command; with it, 14 test files in 30 s in ONE run.
- [`assert.deepEqual(table, [])` narrows the table to never[] for the typecheck](a-test-assertion-can-narrow-a-table-to-never-for-the-typecheck.md) - 8 Dec (PR 1007): the spare passes, CI's `static` goes red; assert on a copy.



















Put each new memory note's pointer here, one line. The fold (`node scripts/module-memory/fold.mjs --apply`, three times a day — 09:00, 15:00 and 21:00 Cairo) files it under its module in ONE PR; once that merges, the next fold removes the line.




























