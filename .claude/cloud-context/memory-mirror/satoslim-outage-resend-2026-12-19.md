---
name: satoslim-outage-resend-2026-12-19
description: "After the 17–19 Dec 2026 Meta payment outage, Phoenix resent the Satoslim confirmation to 101 buyers (77 of 18–19 Dec, then 24 of 17 Dec); the recipe's \"older ones went to the agency\" line is now out of date."
metadata:
  node_type: memory
  type: project
  originSessionId: 469af462-ae75-471f-beda-8a40ee2300f8
  modified: 2026-12-19T19:05:36.346Z
---

On 19 Dec 2026 (~20:50 and ~21:10 Cairo) the Satoslim order confirmation was resent once to the buyers whose first one
Meta refused during the payment outage: 77 of 18–19 Dec (his pick "18–19 Dec only"), then 24 of 17 Dec (his pick
"Resend to them too" when asked about the agency list). 0 refused at once; 4 of the first batch came back "Message
Undeliverable" (number problems, not payment). 7 older one-off refusals (13–16 Dec) were left alone.

**Why:** the greeter never greets an order older than 2 hours, so nothing resends on its own after an outage.

**How to apply:** the recipe is "Resend the confirmation after Meta refused it" in `docs/owner-operations-recipes.md` (PR 1348, corrected by PR 1351, merged 19 Dec 21:13 Cairo). The 6 "Message Undeliverable" buyers (25775, 25784, 25834, 25843, 25844, 25850) went to the agency to call. Related: [[the-satoslim-refused-flag]].
