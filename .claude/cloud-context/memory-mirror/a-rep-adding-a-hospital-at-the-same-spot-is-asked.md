---
name: a-rep-adding-a-hospital-at-the-same-spot-is-asked
description: "Phoenix CRM: adding a hospital within 50 m of one already on the rep's list asks 'Is it this one?', never refuses (PR 1509, opened 23 Dec 2026, waiting for his merge word when written)"
metadata:
  node_type: memory
  type: project
  originSessionId: c2d5ffa1-a2a2-4f1d-bb86-f32257dbd529
  modified: 2026-12-23T22:00:30.263Z
---

His word, 23 Dec 2026: "Warn on same spot". `sameSpotCustomers` in `src/lib/phoenix-crm/same-spot-rules.ts`: AM only, 50 m
from the point the server will keep, on Add new customer and Out of list, Someone new. Never a customer seated in a building,
never the same name (the name check asks that). One tap saves it as new; no distance reaches the rep.

**Why:** reps held some hospitals twice under two spellings, see [[merging-two-phoenix-crm-cards-with-different-names]]. 7 of 10
doubles with two places were within 33 m; about 1 in 13 added hospitals has another within 50 m, more than 1 in 5 within 100 m.
**How to apply:** never turn it into a refusal, and never widen it without measuring again.

Same night: a push carrying the memory mirror was refused by auto mode as sensitive, because the repository is PUBLIC (his
decision, [[the-repo-is-private-since-2026-11-27]]) and the mirrored notes name people, hospitals and sales amounts. The pull
request went out with the code alone; this rule is not yet in `.claude/rules/phoenix-crm-requests.md`.
