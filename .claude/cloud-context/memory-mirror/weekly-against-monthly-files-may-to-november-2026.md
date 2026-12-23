---
name: weekly-against-monthly-files-may-to-november-2026
description: "Every weekly month May to November 2026 compared with the distributors' monthly files on 23 Dec 2026, product by product; what agrees, the September 7,500-can gap, the pre-July product mix-up, the missing uploads"
metadata:
  node_type: memory
  type: project
  originSessionId: 125d8144-2c3c-4f25-8087-5c88e62b346e
  modified: 2026-12-23T21:44:55.133Z
---

Read-only comparison on 23 Dec 2026 (his "Compare every month"): what the weekly page counts per product against the validated Source of Sales uploads. CNS, Anti Infective and Pedia only.

**Agrees:** Overseas May (to the unit, once the product mix-up below is allowed for), Overseas September on 18 of 20 products, Ibn Sina Sato July and September, Direct May, September, October, November, December. Elsewhere the weekly figure is lower because its last sheet is a few days before month end.

**September 2026, Overseas, CORRECTED 23 Dec: he said the sale was CANCELLED ("Cancelled, remove it").** Two minus lines in the week 4 upload (`raw_row->>'correction' = 'september-2026-cancelled-lacto-sale'`), and the upload's own totals lowered by 7,500 units and EGP 2,025,000; undo = delete the two lines AND raise the totals back. September went from EGP 8,070,402 to 6,045,402. What was found: weekly week 4 (sheet of 30 Sep, uploaded 3 Oct) holds 5,000 Lacto Advanced 1 and 2,500 Lacto Advanced 2 at depot "Super KA. W Delta1", EGP 2,025,000 at 270 each. The monthly file uploaded 10 Oct has neither, for any customer. No later sheet returns them. Head Office Lacto is also lower in the monthly file (LA003 by 4,380, LA004 by 6,138).

**May and June 2026, the MONTHLY side:** the Overseas monthly file has no Rispadex 1mg Syp, no Tebofortin drops and no Dopaminect UPA; their units sit inside Conviban 100 mg, Tebofortine 40 mg and Dopaminect 1mg. May proves it exactly: 1,295 + 1,241 = 2,536 and 3,906 + 464 = 4,370. April has no Rispadex Syp or drops either; earlier months were not read. All CNS, so the line's units are whole but product figures are not. Weekly is right.

**July 2026 direct orders, CORRECTED 23 Dec on his choice ("Match the closing"):** weekly held EGP 672,439.65 against the closing direct file's 1,276,548.15 (JUL DIRECT.xlsx, 51 lines), and listed three orders more than once. Added to July week 4: one minus line per region and product cancelling the four weekly sheets, plus the 51 closing lines at their own areas (`raw_row->>'correction' = 'july-2026-direct-to-closing'`). The upload totals rose by 4,433 units and EGP 604,108.50. Undo = delete those lines AND lower the totals. July went from EGP 3,834,931 to 4,439,039. The file has no week dates, so week 4 carries the whole change. Two copies of one fact now: a later change to July's closing direct lines does not reach weekly.

**Weekly sheets that are missing:** Overseas July week 4 (last sheet 25 Jul), EGD July, October, November, RAMCO every month but June, Sofico always, Ibn Sina May and usually its week 4.

**Why:** a gap between the two is only a fault when it is not explained by the last sheet's date, a tender file (`PS-T`, `IS-T`), or a distributor with no weekly sheet.

**How to apply:** repeat it per product, never per total: September's gap was two products out of twenty. See [[weekly-october-2026-moved-depot-sales-corrected]].
