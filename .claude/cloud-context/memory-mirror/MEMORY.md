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
- 🥇 [the Next step box ALWAYS helps him: what needs him, else "still open", else ONE "Idea:"](the-next-step-box-must-not-manufacture-the-next-task.md) - his word, 16 Dec ("A and B both"), replacing 15 Dec's empty box; he SENDS what is in it, so the label stays and an idea never extends what just shipped.
- 🔴 [hand HIM PowerShell, never bash](commands-handed-to-the-owner-must-be-powershell.md) - his Terminal rejects `&&` before anything runs.
- 🔴 [fix means fix - no unrequested work](fix-means-fix-no-unrequested-work.md)
- 🔴 [NEVER approve for the CEO](never-approve-for-the-ceo.md) - he INTERRUPTED his own "approve them both". The work up to the decision is mine; the decision is his.

## Traps that bite any session
- 🔴 **Never re-add a module fact here or to `AGENTS.md`** - it goes in that module's `.claude/rules/<module>.md`; session traps live in §2.1's clusters.


## Inbox — new notes land here
- [Satoslim outage resend, 19 Dec](satoslim-outage-resend-2026-12-19.md) - 101 buyers of 17–19 Dec got the confirmation again (77 + 24); recipe corrected in PR 1351.
- [Nada D13 hand pins, 20 Dec](hand-pins-for-nada-d13-sheet-shops-2026-12-20.md) - 5 sheet codes pinned + العطار الشهداء code freed (114 offered, was 109); the rest not on Google or on no sheet.
- [Ibrahim Rageb's pins, 20 Dec](hand-pins-for-ibrahim-rageb-kafr-battikh-2026-12-20.md) - Pedia D26: القصبي + الوسطاني عبيد pinned; IS 350781 الملاح stays at Damietta city ON PURPOSE.
- [Unmark a certificate filed as a CV](a-certificate-filed-as-a-cv-is-unmarked-by-its-file-kind.md) - set ats_files.kind='certificate'; never the extraction is_cv (per-candidate). Done for 2 files 20 Dec.
- [Ahmed Farag's pins, 20 Dec](hand-pins-for-ahmed-farag-gharbia-1-2026-12-20.md) - AIF D14 Tanta: 11 codes at 8 places, seat 103 → 106 of 106; Tanta's catch-all point 30.78649,31.00037 is never a pin.
- [Khaled Saied's pins, 20 Dec](hand-pins-for-khaled-saied-pedia-gharbia-1-2026-12-20.md) - Pedia D14: 14 codes at 10 places, 115 → 124 shops offered, 89 of 91 doctors; البنداري left (PS 1509023 already on its place).
- [Fatma Gharib's pins, 20 Dec](hand-pins-for-fatma-gharib-zahraa-maadi-2026-12-20.md) - CNS GZ5: علام pinned (IS 429496, PS 1533551, RM 1250271); حميد has no sheet code; أنيس ورمزي = her "الحلفاوي" link.
- [Mai Abdelsamea's pins, 20 Dec](hand-pins-for-mai-abdelsamea-sharkia-2-2026-12-20.md) - AIF D25 Faqous/Kafr Saqr: 7 codes at 6 places, shops offered 76 → 81; Kafr Saqr's catch-all point 30.77829,31.63687 is never a pin.
- [Ragaa Mosaad's pins, 20 Dec](hand-pins-for-ragaa-mosaad-masir-2026-12-20.md) - AIF D16 مسير: ياسر شاهين + الحسيني pinned (4 codes), doctors with an offer 92 → 98 of 100; Masir's sheet shops sit under B199-1, not B199-3.
- [Nora Kamal's pins, 20 Dec](hand-pins-for-nora-kamal-menoufia-1-2026-12-20.md) - Pedia D12: 12 codes at 8 places + 2 street pins, shops offered 93 → 101; اميرة شبل = Google's وليد النبوي; Berket's catch-all 30.638678,31.081111 is never a pin.
- [Mohamed Khaled's pins, 20 Dec](hand-pins-for-mohamed-khaled-fayoum-2026-12-20.md) - AIF GZ6 Fayoum: 20 codes at 15 places + 4 street pins + 4 sign-name codes (اسلام, المطافي, ابو الغيط), doctors with an offer 105 → 114 of 115, shops 27 → 49; the sheets name the pharmacist, the rep the sign; Ibshaway's catch-all 29.357014,30.680538 is never a pin.
- [Hagar Abu zeid's pins, 20 Dec](hand-pins-for-hagar-abu-zeid-cairo-east-2-2026-12-20.md) - Pedia CA4: 12 codes pinned (9 by their sheet street address — his rule: a clear address is pinned on its street), doctors with an offer 103 → 104 of 104, shops 152 → 166; خالد صبحي held back by a person's record of its code — by design.
- [Sherif Medhat's pins, 20 Dec](hand-pins-for-sherif-medhat-cairo-east-2-2026-12-20.md) - AIF Cairo East 2: 31 codes at 24 places + 6 street pins + 2 address pins (احمد السيد, الايمان), shops offered 123 → 153; القلج الجديدة, الصيني and ابو ليلة are pinned but too far from any clinic.
- [Anthropic audit, 21 Dec](max-plan-is-not-api-credit-phoenix-keys-are-another-login.md) - both production keys are ONE Console org (e6c91471) — the "backup" is no backup; spare key = 2nd org; o-gaweesh's Ultra org is unlinked, $0, no keys.
- [The spare no longer joins TCL, 20 Dec](the-spare-no-longer-joins-the-tcl-tablet.md) - it hid on the tablet's hotspot 23:03–23:36 while the laptop sat on the iPhone; TCL removed from netplan + live wpa_supplicant, no reconnect.






















Put each new memory note's pointer here, one line. The fold (`node scripts/module-memory/fold.mjs --apply`, three times a day — 09:00, 15:00 and 21:00 Cairo) files it under its module in ONE PR; once that merges, the next fold removes the line.




























