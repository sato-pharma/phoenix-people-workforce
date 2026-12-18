---
name: never-move-a-vacant-areas-list-to-other-reps
description: "GOLDEN RULE (owner, 17 Dec 2026) - never suggest moving a vacant area's customer list to other reps, and Claude never moves any customer between reps; the system administrator does it by hand in the app."
metadata:
  node_type: memory
  type: feedback
  originSessionId: 58eb4fd7-b71e-4851-9f73-2a3834973b98
  modified: 2026-12-17T19:04:32.671Z
---

🥇 GOLDEN RULE (owner, 17 Dec 2026, ~21:05 Cairo): "never suggest to move the list of a vacant area to other reps. Never. ... this type of change must be done with the system administrator by his hand, not you, Claude. ... Golden rule."

- NEVER suggest, recommend, plan or offer (in a reply, an Idea line, a brief or a doc) moving a vacant seat's or vacant area's doctors to other reps.
- Claude NEVER performs a customer move between reps: no `phoenix_crm_move_customer` call, no `update phoenix_crm_customers set seat_id`, no bulk territory move script, on production or staging. The system administrator (the owner, B-10) does it himself, by hand, in the app.
- Reading moves (`phoenix_crm_customer_moves`) to answer a question is fine.

**Why:** on 23 Nov 2026 a session moved 2,010 doctors from vacant seats to nearby reps under his name, and he had them all reverted the same evening ("every rep keeps his own area"). On 17 Dec a reply's Idea line again suggested rebalancing vacant bricks, and he set this rule.

**How to apply:** a vacant area's list stays on its seat. If a question touches vacancy coverage, answer it; never propose a move. If he asks for a move, tell him it is his to do by hand in the app (SFE's move screen), never run it. Related: [[when-he-says-do-it-claude-does-it-from-the-code]] does NOT cover this; this rule is the exception.
