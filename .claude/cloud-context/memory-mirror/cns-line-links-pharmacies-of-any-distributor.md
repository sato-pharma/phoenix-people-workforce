---
name: cns-line-links-pharmacies-of-any-distributor
description: "Owner ruling 18 Dec 2026 — in the CNS line ONLY, a pharmacy of ANY distributor (Ramco, Sofico, any) can be linked on Customer potential; every other line stays Pharma Overseas and Ibn Sina only."
metadata:
  node_type: memory
  type: project
  originSessionId: f5d7d7fd-39d2-4c7d-bbaf-5c602749cae2
  modified: 2026-12-18T13:19:11.496Z
---

Owner, 18 Dec 2026, about 15:20 Cairo: *"in CNS line only line CNS, any distributor pharmacy can be linked. Suramco okay, Sofico okay, any distributor. CNS only."*

This lifts, **for CNS reps only**, the morning's "No, Overseas and Ibn Sina only" (said for Amr Gbr's list). For a CNS rep, a shop that only Ramco, Sofico or another distributor carries is a valid shop to link, never "not pinnable because Ramco only". This covers Yassin Khalifa's محفوظ and شادي and Amr Gbr's Ramco-only shops. Every other line is unchanged: Pharma Overseas and Ibn Sina only.

**Not built yet (18 Dec):** the code still reads only two books. `distributor_shop_locations` holds `pharma_overseas` and `ibn_sina` only. The "validated" test in `loadCodesOnFile` and the rule "CUSTOMER POTENTIAL ALSO OFFERS THE IBN SINA AND PHARMA OVERSEAS PHARMACIES…" in `.claude/rules/phoenix-crm-visit-pharmacy.md` name those two only. A CNS-only third book needs a PR that edits that rule line, and a Ramco pin must never be squeezed into one of the two existing books.

**Why:** the CNS line sells through every distributor, so for CNS a Ramco shop is a real outlet for the doctor's prescriptions.

**How to apply:** for a CNS rep's list, search and offer every distributor's shops. For any other line, keep the two books. Related: [[hand-pins-for-yassin-khalifa-sheet-shops-2026-12-18]], [[hand-pins-for-amr-gbr-sheet-shops-2026-12-18]].
