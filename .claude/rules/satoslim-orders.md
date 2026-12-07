---
paths:
  - "src/lib/satoslim-orders/**"
  - "src/components/admin/satoslim/**"
  - "app/**/satoslim/**"
  - "tests/satoslim-*"
  - "supabase/migrations/*satoslim*"
---

# Module memory — Satoslim online orders

**Scope:** Satoslim's online orders from the agency's Easy Orders store: the two-minute sync, the dashboard, the returns sheet, the 09:00 email and the buyer's WhatsApp confirmation.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **Only four seats and Ahmed Amin see Satoslim's online figures: Super Admin, CEO, Finance Manager, Marketing Manager by role, Ahmed Amin (OF-0001, plain Employee role) by HR id** (owner, 6 and 7 Dec 2026). `canViewSatoslimDashboard(role, hrId)` in `src/lib/satoslim-orders/access.ts`; every door and the portal rail's `showSatoslimTab` pass the HR id; never widen the Employee role. Satoslim stays confidential everywhere else (`canViewRestrictedProducts`: CEO and Super Admin) — this dashboard never widens Sales Intelligence, Monthly Closing or an export.
- 🔴 **The Easy Orders key is the ID column of the store's Public API key, never the `ek_…` text** — both `ek_` values the owner pasted were refused "Api-Key not valid"; the working key is the UUID in Settings → Public API ("Orders", orders:read). Railway only (`EASY_ORDERS_API_KEY`), never committed.
- **Easy Orders has no "list orders" call; one order per call by its number, 40 calls a minute** — `GET https://api.easy-orders.net/api/v1/external-apps/orders/short/:n` with header `Api-Key`; a missing number answers 400 "record not found". Every two minutes (even minutes, never 09:57) the sync reads at most 30: new orders first, then the history backwards to order 1 (25,411 orders on 6 Dec 2026, about 28 hours).
- **Easy Orders records no returns, and ~93% of its orders stay "pending" for ever** — returns come ONLY from the agency's daily returns sheet uploaded on the dashboard (owner's pick, 6 Dec 2026). A day with no sheet is never shown or mailed as a bare zero. The panel offers the blank template and an export of the period's returns (owner, 7 Dec 2026, `returns-workbook.ts`): the export's first three columns are the template's, so it loads back unchanged, and its total line stays out of column 1.
- **The buyer's name, phone and address serve TWO things only: the WhatsApp confirmation and the orders export** (owner, 7 Dec 2026: "export … with full details address and number and everything related to the order") — never on the dashboard's screens or in the email; no e-mail or IP is copied. The export (`orders-workbook.ts`, `/api/admin/satoslim/orders/export`) is the dashboard's seats only, audited as `satoslim_orders_export`, a filter on every column and SUBTOTAL totals above the header. Orders copied before 7 Dec have `details_copied=false`: the sync re-reads 20 a run (`detailsReadsFor`) inside the 30-read budget, and until then the export says "Still being copied" — never a blank.
- **The 09:00 email goes To the CEO (AA), CC the Finance and Admin Manager (B-185) and the Marketing Manager (A-9)** (owner, 6 Dec 2026), work emails read live by HR ID, `replaceRecipients: true`, once a day by `satoslim-daily-report:<date>`. A failed read throws (no email) rather than mailing "no orders".
- 🔴 **The buyer's WhatsApp bot is OFF by default and sends only in production**, from the old recruitment line (owner's pick, 6 Dec 2026); the switch and every word live on `/admin/satoslim/whatsapp` (Super Admin only) — an absent row means the code default in `src/lib/satoslim-orders/whatsapp/rules.ts`.
- **The conversation row is the claim: one template per order, at most 3 per number per Cairo day, never an order older than 2 hours** — a skipped order still gets a `skipped` row so it is never greeted late. Its buyers' replies are split out of recruitment's inbox in `app/api/webhooks/whatsapp/route.ts`, done chats included, for 7 days.
- **After the buyer's first tap the bot asks عربي or English, and every later message goes in that language** (owner, 6 Dec 2026). The pick is `answers.language`; English questions are `prompt_en` and option `titleEn`, English replies are `<key>.en` rows; an English text never written falls back to the English default, then the Arabic. The language question itself is one shared message (`language_ask`, no `.en`).
- **After the closing message the bot sends a questions menu: delivery, offers, medical** — the owner's answers from the agency (Cairo 48 h, elsewhere 3–5 working days; 1/2/3/5 boxes 330/495/660/990; pregnancy or breastfeeding never; controlled diabetes or pressure safe; anything else → the doctor's Facebook page). A menu tap or typed question is answered every time and never uses up `after_done`. Button words live in code (≤ 20 characters); the answers are edited on the page.
- **The offers answer is a LIST the buyer picks an offer from, and a picked or written offer is understood** (owner, 7 Dec 2026: "when i choose the offers it didn't understand" — his typed "علبتين" got the after-chat reply). `SATOSLIM_OFFERS` (1/2/3/5 boxes at 330/495/660/990) must match the "Offers and prices" reply; `parseOfferChoice` reads the tap (`OFFER|n`), a count with a box word, "علبتين", or a bare count only right after the list (`offers_shown`). A price question ("بكام", "?") is NEVER a choice — it gets the list. The choice is kept as `offer_choice`, shown on the page as "Picked the offer", answered by the editable `offer_chosen` reply; Phoenix changes nothing on Easy Orders.
- **The shared Recruitment/Satoslim number is being renamed "Sato Pharma"** (owner's pick, 7 Dec 2026; requested through the Graph API `new_display_name`, Meta review) — one number has one name and one picture, so candidates see it too. The picture is to be a Satoslim picture he supplies.
- **Satoslim online orders never enter Monthly Closing** — a Head Office product's own channel; units of another product in an order are never added to Satoslim's.
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
