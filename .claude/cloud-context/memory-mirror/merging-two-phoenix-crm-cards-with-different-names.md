---
name: merging-two-phoenix-crm-cards-with-different-names
description: "How two Phoenix CRM cards of one hospital under two names are merged on one rep's list, the backup schema of 23 Dec 2026, and the same-plan-day refusal that is the owner's to decide"
metadata:
  node_type: memory
  type: project
  originSessionId: c2d5ffa1-a2a2-4f1d-bb86-f32257dbd529
  modified: 2026-12-23T21:40:47.725Z
---

On 23 Dec 2026 the owner said "Merge the doubles". Four pairs of hospital cards on one rep's list were merged on
production: مستشفى كفر الشيخ العام and مستشفي كفر الشيخ الجامعي (Rania Alaa, CNS), مستشفى الشامله اسيوط (Nora Samir
Selim, Pedia), مستشفى طلخا العام (Rowaida El Bastawesy, Pedia).

**Why:** `scripts/phoenix-crm-merge-same-seat-duplicates.ts` and the duplicates board pair only cards whose folded
names match. A hospital saved under two different names is never offered there, and a visited one then shows as not
visited.

**How to apply:**
- Prove the pair by the rep's own visit and place GPS first (these were 0 to 5 m apart; the general hospital 160 m,
  inside one ground).
- Back up the cards and their child rows into a dated schema (`phoenix_crm_merge_backup_20261223` is this one), then
  dry-run `phoenix_crm_merge_duplicate_customer` inside a `do` block that ends in `raise exception`, which rolls back.
- The keeper must be validated and hold an active place; the actor is the person who ordered it.
- 🔴 `phoenix_crm:plan_same_day` means both cards sit on one plan day. Merging then deletes a line of a plan, so it
  is ASKED of the owner, never worked around. He chose "Merge, delete one line" for طلخا, 21 Dec 2026 only.
- Same seat only. A customer is never moved between reps by Claude.

Before calling a rep's hospital list neglected, read `employees.work_half`: Ahmed Farag and Mohamed Gamal are
`pm_only` by his decision of 17 Dec 2026 and owe no hospital visit.
