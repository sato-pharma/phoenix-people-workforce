---
name: weekly-october-2026-moved-depot-sales-corrected
description: "October 2026 weekly sales were corrected on 23 Dec 2026 with 21 added zero lines for sales Pharma Overseas moved between depots; how it was proven, done and undone"
metadata:
  node_type: memory
  type: project
  originSessionId: 125d8144-2c3c-4f25-8087-5c88e62b346e
  modified: 2026-12-23T21:20:03.900Z
---

Weekly sales, October 2026, Pharma Overseas (`PS`): week 1 held most sales under "Unallocated POS", and from week 2 the same units stood under named depots, so both were counted. The owner chose "Correct October" on 23 Dec 2026 after seeing the before and after.

**What was done:** 21 lines of zero units and zero value were INSERTED into `weekly_sales_rows` in the October uploads (10 in week 2, 5 in week 3, 6 in week 4), one per product and depot on the sheet after the last one that carried it. De-cumulation then takes the moved sales back. No uploaded line was changed. October went from EGP 5,091,659 to 4,808,128 and week 2 from 1,031,097 to 750,299; stock unchanged. Read back through `loadWeeklyDashboard`.

**Where "Unallocated POS" comes from:** our own import, not a Pharma Overseas depot. `parser.ts` writes one such line per product when the row total in the sheet differs from its depot columns. October week 1 had totals with almost no depot figures; from week 2 the depots were filled.

**The opposite fault, November 2026, CORRECTED 23 Dec on his choice:** on the week 4 sheet Lacto Advanced 1 and 2 had depot figures (648 and 460 units) but a row total of zero, so the import wrote -648 and -460. Two cancelling lines were added to that upload (`raw_row->>'correction' = 'november-2026-zero-total-lacto'`) and its own totals raised by 1,108 units and EGP 299,160. November went from EGP 4,476,171 to 4,775,331. Undo = delete the two lines AND lower the upload totals by the same amounts. Week 3 carried no Lacto sales, so week 4 holds both weeks. The import no longer trusts a zero total over depots that sold: pull request 1503, merged 23 Dec 23:37 Cairo.

**December 2026, LEFT AS IT IS on his word (23 Dec, "Leave until final file"):** ten Overseas lines, EGP 20,916 above the week 3 sheet, nearly all Private Hospitals Giza (Lacto Advanced 2: 48 units, Lacto Advanced 1: 24), there in week 1 and gone from week 2, not seen under another depot. When Pharma Overseas' December monthly file is in Source of Sales, compare product by product, then show him the before and after. Do not raise it before that.

**Find or undo:** `raw_row->>'correction' = 'october-2026-moved-depot-sales'`; deleting exactly those 21 rows undoes it. Re-uploading an October PS sheet loses the lines in that week.

**Proof used, before any other month:** compare three figures per product: the last weekly sheet, that plus the vanished lines, and Pharma Overseas' monthly Source of Sales file. In October the monthly file sat just above the last sheet and well below the sum (TE002: 4,306 / 5,964 / 4,600).

**Why:** a line that vanished is not always a move. It can be a line the distributor really left out, so never turn this into a rule in the engine or correct another month without that proof. August's largest vanished line (tender depot, DO001, 663 units) is NOT shown to be a double count: the monthly Pharma Overseas file equals the last sheet (1,677) and the separate Overseas Tender file holds 1,033 units.

**How to apply:** the Weekly Sales Dashboard names such lines ([pull request 1496](https://github.com/sato-pharma/phoenix-people-workforce/pull/1496), a warning only). The three vanished Head Office lines (SS001 twice, RY001) were left alone, because Weekly Sales never counts Head Office. See [[head-office-products-are-not-tracked-weekly-golden-rule]].
