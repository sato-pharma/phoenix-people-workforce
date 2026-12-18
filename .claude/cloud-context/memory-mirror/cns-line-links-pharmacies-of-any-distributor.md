---
name: cns-line-links-pharmacies-of-any-distributor
description: "Owner ruling 18 Dec 2026 — in the CNS line ONLY, a pharmacy of ANY distributor (Ramco, Sofico, any) can be linked on Customer potential; every other line stays Pharma Overseas and Ibn Sina only."
metadata:
  node_type: memory
  type: project
  originSessionId: f5d7d7fd-39d2-4c7d-bbaf-5c602749cae2
  modified: 2026-12-18T13:46:50.473Z
---

Owner, 18 Dec 2026, about 15:20 Cairo: *"in CNS line only line CNS, any distributor pharmacy can be linked. Suramco okay, Sofico okay, any distributor. CNS only."*

This lifts, **for CNS reps only**, the morning's "No, Overseas and Ibn Sina only" (said for Amr Gbr's list). For a CNS rep, a shop that only Ramco, Sofico or another distributor carries is a valid shop to link, never "not pinnable because Ramco only". This covers Yassin Khalifa's محفوظ and شادي and Amr Gbr's Ramco-only shops. Every other line is unchanged: Pharma Overseas and Ibn Sina only.

Then *"no el qema no"*: El Qema (QM) is never one of the books, and neither is EPDA-Pharmacies (EP-PHS, whose codes repeat across bricks).

**Built 18 Dec, PR 1291** (sato-pharma/phoenix-people-workforce#1291, branch `codex/cns-any-distributor`). Its two migrations, 20261218152443 and 20261218153634, are applied to production before the merge. The books are `OTHER_SHOP_BOOKS` in `src/lib/venues/shop-books.ts`: ramco, sofico, egd, epda, mec and el_ezaby. Only `linksAnyDistributor(seat.lineCode)` (CNS) reads them. The rule is the "THE CNS LINE ALONE IS OFFERED EVERY DISTRIBUTOR'S SHEET PHARMACIES" bullet in `.claude/rules/phoenix-crm-visit-pharmacy.md`.

🔴 **The incident:** between the two migrations, the old code's sheet gate (PS and IS codes only) settled 60 of these shops `not_one_shop` unsearched, at 15:37 Cairo. The queue now hands them out only with `p_other_books`, and the 60 rows were deleted.

**Why:** the CNS line sells through every distributor, so for CNS a Ramco shop is a real outlet for the doctor's prescriptions.

**How to apply:** for a CNS rep's list, search and offer every distributor's shops. For any other line, keep the two books. Related: [[hand-pins-for-yassin-khalifa-sheet-shops-2026-12-18]], [[hand-pins-for-amr-gbr-sheet-shops-2026-12-18]].
