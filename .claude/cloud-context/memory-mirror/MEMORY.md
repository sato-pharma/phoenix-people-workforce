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
- [AEGIS lives in F:\AEGIS](aegis-lives-in-f-aegis.md) - the app plus every QMS paper in F:\AEGIS\QMS; he starts it with Start AEGIS.cmd (14 Dec 2026).
- [AEGIS live read + owner Admin until Validation](aegis-live-read-and-owner-admin-until-validation.md) - `aegis-live.sh "<SELECT>"` read-only; builder rule lifted 14 Dec, he steps down before VP-001 (14 Dec 2026).
- [hr-premium-identity repo skill header needs quotes](hr-premium-identity-skill-header-needs-quotes.md) - strict YAML fails at line 2; quote it in the next PR touching .claude/ (user copy fixed 14 Dec 2026).
- [Prompt hooks all failing with exit 66 = Windows shutting down](prompt-hook-exit-66-means-windows-was-shutting-down.md) - battery power-off or Start-menu restart killed them mid-run; the hooks are fine (14 Dec 2026).
- [Laptop battery holds 49% and dies under load](laptop-battery-holds-half-and-dies-under-load.md) - a Kernel-Power 41 with no dump is power loss; 5 Dec and 8 Dec crashes were the battery (14 Dec 2026).
- [AEGIS papers load through domain functions over ssh](aegis-papers-are-loaded-through-domain-functions-over-ssh.md) - 34 Phase 0 drafts loaded 14 Dec 2026; codes can't be chosen; appendices and reports have no type yet.
- [Spare CHAOS disk stays unmounted after a crash](spare-chaos-disk-stays-unmounted-after-a-crash.md) - dirty NTFS after an unclean shutdown; `sudo ntfsfix -d /dev/nvme0n1p6` then mount (14 Dec 2026).
- [No frame of a video may show Claude](no-frame-of-a-video-may-show-claude.md) - owner rule 14 Dec 2026: no Claude app, chat, model name or extension in any video; audit the rendered frames before sending.
- [The app ignores disabledMcpServers for claude.ai connectors](the-app-ignores-disabledmcpservers-for-claude-ai-connectors.md) - Supabase PHAROS stayed connected in Phoenix sessions though listed off; pharos-sql-guard.mjs now refuses its writes there, reads stay (14 Dec 2026).
- [AEGIS backup buttons + laptop copy](aegis-backup-buttons-and-laptop-copy.md) - aegis#13 live (1.4.0); laptop task installed; a scheduled task must never run a script from AppData\Local (the app's private copy) (14 Dec 2026).




















Put each new memory note's pointer here, one line. The fold (`node scripts/module-memory/fold.mjs --apply`, three times a day — 09:00, 15:00 and 21:00 Cairo) files it under its module in ONE PR; once that merges, the next fold removes the line.




























