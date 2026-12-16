---
name: the-daily-customer-potential-sheet-one-per-line
description: Omar's daily Customer potential tracking picture, one per line in that line's identity, built by ~/.claude/scripts/potential-daily/build.mjs and sent to him at 09:00; he forwards it to the groups himself.
metadata:
  type: project
---

Since 16 Dec 2026 Omar gets a daily Customer potential picture, a separate one for Anti-Infective, CNS and Pedia: every working rep with total customers, potential filled, each product's Rx and total Rx. A rep with nothing shows 0, never a blank.

**Why:** his words: "I want you on a daily basis. I will send a tracking, very premium ... polished in every group ... a separate one ... والاصفار اصفار". "الرويا" is Royafloxacin and "الساجينكو" is Saginkgo.

**How to apply:** run `node ~/.claude/scripts/potential-daily/build.mjs`; output and `totals.json` go to `F:\Phoenix Workforce\Reports\Customer Potential Daily\<date>\`. The scheduled task `customer-potential-daily-sheets` runs it at 09:00 Cairo and sends the pictures to him only; HE forwards them. Same counting rules as the app's Customer potential board (validated PM customers, no test rows), but vacant territories are left out. Never run a background clean-up on the Royafloxacin carton: its white face is transparent, so the printed name gets erased.
