---
name: loading-el-ezaby-month-from-his-sheet
description: "Recipe: El Ezaby (EZB) sends one picture a month (item code, name, qty, price, discount); split it over the 12 El Ezaby branch customers by October's owner ruling, skip any line whose month is published and locked unless he says unlock; Nov 2026 loaded 6 Dec"
metadata:
  node_type: memory
  type: project
  originSessionId: c75468ba-9ecd-4f42-8121-c3988947e963
  modified: 2026-12-06T12:21:03.400Z
---

El Ezaby (distributor `EZB`, the pharmacy chain) has no export: the owner sends a picture of its monthly sheet
("مبيعات شركة SATO PHARMA ... لشهر <month>": item code, item name, quantity, unit price, discount, cost, total).
Item codes seen: 3205580 Royafloxacin → RO001 (Anti Infective) · 3210336 Saginkgo → SA001 (Anti Infective) ·
3210375 Satoslim → SS001 (Head Office) · 3210335 Ivyronc → IV001 (Pedia).

**The split (his October ruling; the 12 customers are mapped with source `owner-ruling-2026-11-10-el-ezaby-october`):**
EZB-CA1..CA6 and EZB-GZ1..GZ5, GZ7, named `صيدليات العزبي - <branch>`, one per Cairo/Giza area (no Fayoum, no Beni Suef).
- Cairo takes ceil(qty/2) of each product, Giza the rest (October: Ivyronc 87 → 44/43).
- Inside a region, whole packs evenly over the branches whose area is NOT "Others" on the product's line
  (`au_v_line_area_map`). Extra packs go to the first branches in area-code order, and any part pack goes to the next one.
- Head Office has no line map, so all 12 branches take it.
- Nov 2026 lists: Pedia CA1-4, CA6 + GZ1-5, GZ7; Anti Infective CA1-4, CA6 + GZ1-5; Head Office all 12.

**How:** Phoenix template rows (Distributor Name `El Ezaby`, code `EZB`, invoice date = the month's last day),
`recognizeWorkbookFiles("EZB", …)` then `persistNormalizedBatch` exactly as `app/api/sales/normalizer/import/route.ts`.
Values recompute at Sato's factory price, so they never equal El Ezaby's own total. Run it on a spare, never this laptop
under 1.8 GB free. A script outside the checkout needs a `node_modules` junction beside it, or `exceljs` does not resolve.
The 6 Dec scripts are kept on the office spare in `C:\PhoenixSpare\ezaby-nov\` (`build-and-recognize.ts <out.xlsx> [codes]`, `import-november.ts`).

**🔴 Read `monthly_closing_publications` and `monthly_closing_locks` first.** A product whose line is already
published and locked for that month stays out unless he says to unlock it.
- 6 Dec 2026: Anti Infective November had been locked since 4 Dec. His answer was "Leave them out (Recommended)", so
  Royafloxacin 17 and Saginkgo 4 (EGP 1,714) were NOT loaded.
- November batch `2e822ac7-e20a-427a-99a3-1a9ee558630b`: 23 rows, Ivyronc 118 (EGP 3,584.25), Satoslim 41.6 (EGP 7,907.33).
- Related: [[when-he-says-do-it-claude-does-it-from-the-code]], [[the-office-pc-is-also-the-office-spare]].
