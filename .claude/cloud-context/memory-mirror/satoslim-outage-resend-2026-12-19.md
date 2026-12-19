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

**How to apply:** the recipe in `docs/owner-operations-recipes.md` ("Resend the confirmation after Meta refused it",
PR 1348) still says the 17 Dec orders "went to the agency as a list"; correct that line in the next Satoslim PR — it
is a docs-only edit, so never a PR on its own. Related: [[the-satoslim-refused-flag]].
