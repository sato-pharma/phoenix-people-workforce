---
name: landmark-pins-for-sheet-shops-esraa-2026-12-18
description: "7 distributor_shop_locations rows for Esraa Fotooh's Gharbia shops were pinned BY HAND at the landmark their sheet address names (owner: \"Get the nearest landmark. Pin.\") - not by the name check; their candidates were settled so January's run leaves them alone."
metadata:
  node_type: memory
  type: project
  originSessionId: 5de164f1-02d5-4ee6-8bfe-c808881ac3b7
  modified: 2026-12-18T11:29:45.125Z
---

On 18 Dec 2026 the owner, reading why 39 of Esraa Fotooh's 61 pharmacies were not offered on Customer potential, wrote "Get the nearest landmark. Pin." Rows written by hand in production `distributor_shop_locations` (verdict `located`), each with its `distributor_shop_candidates` row settled:

- محمد شاهين, PO 1553152 + IS 446612: the crossing of ش قناة السويس and ش الجمهورية, Mahalla (OpenStreetMap crossing node 6886132699). The searched Google pharmacy ChIJObwu_I279xQRdYU2BYxjCro stands 7 m from it. 🔴 That place is also the searched answer for 22 other Mahalla shops.
- بدر الصباح القناوي, PO 1511785 + IS 386626: Google pharmacy ChIJw4Mn9fOj9xQRkP8Dq3G0OF4 in الراهبين, 213 m from مسجد الترعة.
- مصطفى نبيل الطرشوبي, PO 1520835: عمارات الأوقاف complex, ChIJm7gVYVij9xQR1AaaIP6e0TM.
- احمد المكاوي, PO 1549176: the labour office ChIJ90_AV2qj9xQR94x9fSKZAE8. The searched pharmacy disagreed by 4.7 km.
- ابو العزم, IS 363395 (was `another_name`): النادى الزراعى, ChIJt52cQDGj9xQRczrGdT6XLWc. Moderate confidence.

A landmark was identified by Google's free id-only search ranking: an exact-wording single answer, or the name literally in its address. Its point came from the month's free `point` allowance. The undo is in the session scratchpad (`landmark-pins-rollback.sql`), and the previous `363395` row was `another_name` with no point.

**Why:** Of her 39, only 5 sheet addresses name a landmark. The sheets cut every address at about 30 letters ("…بجوار" with nothing after it), and the rest give only a village or a street with no number.

**How to apply:** a `located` row whose place is a mosque, a club or an office is one of these, not a defect. Before generalising landmark pins to every shop, ask him: it amends the 🔒 "placed from their own sheet address" rule in `phoenix-crm-visit-pharmacy`. Related: [[answer-him-with-a-short-summary-first]].
