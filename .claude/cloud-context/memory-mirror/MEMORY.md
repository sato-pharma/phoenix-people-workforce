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

- [Phoenix CRM: a rep adding a hospital at the same spot is asked](a-rep-adding-a-hospital-at-the-same-spot-is-asked.md) - 23 Dec, his "Warn on same spot", PR 1509; within 50 m, one tap goes on, never a refusal; 🔴 the memory mirror was refused in a push: the repository is public and the notes name people.
- [Weekly sales against the monthly files, May to November 2026](weekly-against-monthly-files-may-to-november-2026.md) - 23 Dec; September's cancelled 7,500-can Lacto sale (EGP 2,025,000) taken out on his word, how to undo it; July direct orders matched to the closing; before July the monthly file puts Rispadex Syp under Conviban 100.
- 🔴 [Phoenix CRM: merging two cards of one hospital under two names](merging-two-phoenix-crm-cards-with-different-names.md) - 23 Dec, his "Merge the doubles", four done; both on one plan day = ask him, never work around it; afternoon-only reps (`work_half`) owe no hospital visit.
- 🔴 [A local Phoenix cuts reps off Telegram](local-runs-cut-reps-off-telegram.md) - 23 Dec; "chat not found" = our test bot, never the rep; read the connection today before calling anybody unreachable.
- [Weekly sales, October and November 2026: two Overseas corrections](weekly-october-2026-moved-depot-sales-corrected.md) - 23 Dec; October counted twice, November Lacto cancelled by a zero total; both corrected on his choice, how to undo them; December (EGP 20,916) waits for the final Overseas file, his word; 🔴 never correct another month without the same proof against the monthly file.
- 🔴 [Phoenix CRM: approving a building now validates its hospital by itself](approved-building-does-not-validate-the-hospital-row.md) - 23 Dec, PR 1492; an old one is dated by hand with the ORIGINAL approval date, his word: never today's date.
- 🔴 [Satoslim materials folder: only finished work we made](satoslim-materials-folder-only-finished-work.md) - 23 Dec, his word; no screenshots, references, Noor or Fatma videos, old product papers, rejects or order sheets; when he points at two files he means the whole kind, in every subfolder.
- [Satoslim: the twelve motion clips and the two-box post](satoslim-motion-clips-verdict-2026-12-23.md) - 23 Dec; which clips may be used and why; 🔴 the two-box offer video is WITHDRAWN (ordinary, about 6 of 10); never offer a flat box-and-price card as a post.
- 🥇 [Files he drops with no words: judge the best use and use them](assets-he-sends-are-used-at-claudes-judgment.md) - 23 Dec, his word; never ask what they are for; nothing goes live without his yes; the real Satoslim box closing shot for videos is in `F:/Satoslim Management/01 Meta Ads`.
- [Pedia nearest fill, six reps](pedia-nearest-fill-six-reps-2026-12-23.md) - 23 Dec; 151 links as the reps on his "Link the nearest"; only Norhan Samir's 2 doctors stay at 1; undo list in `F:/PHX backup/phoenix-crm-pedia-19-sheets-20261223`.
- 🔴 [Satoslim REAL box: what it prints](satoslim-real-box-print-file-facts.md) - 23 Dec; from the printer's file: it prints the OLD number 6059/2023; 2025/12088 is current (his word, 23 Dec), never show the small-print side readable; dose panel, directions, true colours; kit in `F:/Satoslim Management/09 Identity/Real box kit`.
- 🔴 [Satoslim identity: the orange line and خلّيها بنظام](satoslim-identity-khalliha-benezam.md) - ✅ APPROVED by him 23 Dec about 14:45; read before any Satoslim design, page or picture; skill `satoslim-identity`; `F:/Satoslim Management/09 Identity`; its moving character زحمة (his drawings) is LIVE on the store page since 23 Dec 16:54 ("Save it live"), on no other screen; ChatGPT has a taught "Satoslim" project; 🔴 the Cairo cover is NOT live (his word, 14:52).
- [Resignations: 37 approved exits completed in bulk, no notices](resignations-completed-in-bulk-without-notices.md) - 23 Dec, his word; the screen's Complete sends one notice per person; prove the four steps hold first; Momen Shehata's decision is still his.
- [Tulango Slim, Satoslim's main competitor: studied](tulango-slim-competitor-study-2026-12-23.md) - 23 Dec; no live Meta ads found, sells through doctors, pharmacies and buses; its box lasts 10 days, ours 15; never name it in an ad.
- 🔴 [Satoslim pictures: the Nutriville way](satoslim-pictures-the-nutriville-way.md) - 23 Dec; the look he said he liked: a real person, the box in the hand, one short spoken line in huge tilted letters; never their fat-burning claim, doctor or children.
- 🥇 [Pictures: prompts first, he sends, Claude assembles](pictures-prompts-first-then-he-sends-then-claude-assembles.md) - 23 Dec, his golden rule; never show a finished design before handing him the ChatGPT prompts; 🔴 never an ordinary product-on-white picture, every prompt carries an idea.
- 🔴 [Satoslim competitors: how they sell](satoslim-competitors-how-they-sell.md) - 23 Dec; read before any Satoslim ad, offer or picture; same 2+1 offer as ours but with free shipping (Fat Boom 700 at the door, ours 735); 🔴 Garcinia carries a rare liver warning: every "who it does not suit" line names the liver (his yes, 23 Dec), never write "safe".
- 🔴 [Satoslim posts: read the post guide first](satoslim-post-guide-from-the-page-audit.md) - 23 Dec; from the audit of all 136 posts; price first, a link on every selling post, the box as the hero; the side of the box says "Film coated tablets".
- [Satoslim: three video scripts written, not filmed](satoslim-three-video-scripts-2026-12-23.md) - 23 Dec; Facebook and Instagram only; 🔴 TikTok does not list weight-loss supplements as allowed in Egypt; Law 206 of 2017 may need an advertising licence, for the regulatory people.
- [Satoslim Claude + ChatGPT system: plan proposed, not approved](satoslim-claude-chatgpt-system-plan.md) - 23 Dec; four stages, read only first; build nothing before his yes; the plan is in `F:/Satoslim Management/07 Plans and rules`.
- 🔴 [Browser work: Edge and the Phoenix HR Chrome only](work-only-in-edge-and-the-phoenix-chrome.md) - 23 Dec, his word; never open another Chrome profile, never ask him to sign in to one.
- 🔴 [Satoslim agency quit; the four are out of Meta](satoslim-agency-left-access-removed-2026-12-23.md) - 23 Dec; removed from the ad accounts, page, Instagram and company account; the satoslim.eg password changed by him at 10:57; still open: the partner company "Sato pharma", which owns the main ad account; the agency still holds the TikTok ad account (half the orders): ask for access, never a transfer, which stops the ads; who ships is unknown. His pick: Hossam Reda answers the handed-over Messenger and Instagram chats.
- [Claude in Chrome: pick the browser first](claude-in-chrome-pick-the-browser-first.md) - 23 Dec; his Chrome AND Edge are both connected; "tab not in the group" or a frozen page can be the other browser: `list_connected_browsers`, then `select_browser`.
- [Deep audit of the laptop and the spare, 23 Dec](laptop-and-spare-deep-audit-2026-12-23.md) - no leak, nothing left over to clean; slow = read Explorer first (a Recycle Bin emptying took 5 to 7 threads), then the Claude app's own pages (a browser tab left open in another session burned 1.2 threads unseen for two hours); read the app in RAM (3.1 GB), not reserved (9.5 GB): an idle session holds about 15 MB; the 16 GB is soldered; the memory test was cancelled one minute into the 07:36 restart and is set again for the next one (his word, 07:55): read the newest result, the 07:37 one is the cancelled run; the three sudden power-offs came with the charger off; the spare's limit is heat (93 C) and it runs on QUIET cooling since 23 Dec 07:43, his complaint about the noise; never back to the loud mode unasked.
- [Satoslim store page in satopharma.com's idea and the approved identity: SAVED LIVE 23 Dec 16:19](satoslim-store-page-sharp-redesign-2026-12-23.md) - on his "Save Satoslim page live"; the character زحمة moves in its cover since 16:54 on his "Save زحمة live" (undo of that alone = import `landingPageData.main.identity-saved-2026-12-23.json`); source and build in `F:/Satoslim Management/02 Store - Easy Orders/Page backups/sharp-2026-12-23`; undo of the whole redesign = import `landingPageData.main.liver-2026-12-23.json`; 🔴 the store refuses a page save over about 60,000 bytes and its screen wrongly says "no more than 40 sections": the build squeezes by default; the store's picture box takes WebP, moving ones too, and keeps them as they are; the fullness, appetite and fat lines and the buyer's "شبعانه" bubble left the main page at 17:02 on his "Remove those lines"; 🔴 the hidden second entry `SatoSlimmT` is NOT changed: it still shows the old page with those lines, his to decide; 🔴 never convert video on the spare laptop (it dropped off the network).
- 🔴 [Satoslim's ingredient watch lives in PHAROS, in its own lane](satoslim-ingredient-watch-lives-in-pharos.md) - 23 Dec, his two choices: own "product watch" lane (never a normal PHAROS ingredient, never a Phoenix watcher) and Garcinia only; PHAROS pull request 271; the NIH fact sheets refuse automated readers. 🔴 His concept for the posts (same day): research on what the COMPETITORS carry and Satoslim does not, always with the reference and its link, then "خالي من"; never "أأمن"; PHAROS pull request 272. 🔴 No draft has been written yet: PHAROS's Anthropic API account has no credit ("Your credit balance is too low", read 23 Dec from the run after pull request 273); the 25 reviews wait, and every PHAROS model call is refused until he adds credit on the Console's billing page.
- 🔴 [Satoslim product kit: the real box, and the number it prints](satoslim-product-kit-2026-12-23.md) - 23 Dec; the file to attach to every picture prompt, main copy in `09 Identity/Real box kit`; the box prints the OLD number NFSA 6059 / 2023; 2025/12088 is current (his word, 23 Dec, about 12:25), so every text keeps it.
- [Charger alert: skipped](charger-alert-skipped.md) - 23 Dec, his word "skip"; never offer it again; on a "make it faster" request apply what is safe first and lead with the measured gain, no ideas beside it.
- 🔴 [Satoslim free tools audit](satoslim-free-tools-audit-2026-12-23.md) - 23 Dec; read before proposing any tool or connection for Satoslim; the store keeps a list of 317 refused orders nobody works; Meta and TikTok run their own free ads connectors; nothing set up, each waits for his choice.
- [Integration lists of 22 and 23 Dec: 61, then 52 free](integration-lists-2026-12-22-23.md) - 23 Dec; read before listing any integration again; never re-serve these or November's 117; WHO data, Google News feeds and Cloudflare's outage data are not free for a company; SOS and PHAROS share nothing with Phoenix.
- [Recipe: settle Location integrity cases in bulk, from the code](settle-integrity-cases-in-bulk-from-the-code.md) - 23 Dec; `settleManyIntegrityCases` as B-10 from his real login row, dry run then `--apply`; first used on the 52 "place outside its brick" cases on retired places; script and the list of ids in `F:/PHX backup/phoenix-crm-integrity-settle-retired-places-20261223`; not yet in the recipes file.






















Put each new memory note's pointer here, one line. The fold (`node scripts/module-memory/fold.mjs --apply`, three times a day — 09:00, 15:00 and 21:00 Cairo) files it under its module in ONE PR; once that merges, the next fold removes the line.




























