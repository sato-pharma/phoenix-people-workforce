---
name: menyet-el-nasr-brick-pin-was-6km-off-2026-12-19
description: "19 Dec 2026 — منيا النصر B188-2 (Dakahlia 3) centroid sat 6.5 km NE of the town, so every Menyet El Nasr validation filed under دكرنس and the brick's 154 sheet pharmacies were never offered; re-pinned, 28 places refiled, 146 shop searches cleared, Yara Youssef's 5 doubles merged"
metadata:
  node_type: memory
  type: project
  originSessionId: 35a9372a-02f7-4bd8-bf17-e0e85f03e17b
  modified: 2026-12-19T17:17:08.009Z
---

Rep Yara Youssef Mohamed (Pedia, SEAT-PED-REP-D23, Dakahlia 3) reported: doctors validated in Menyet El Nasr show as Dekernes, no pharmacy is offered there, some doctors are on her list twice.

**One wrong pin caused the first two.** `geo_locations` id 4242 (`brick_centroid`, B188-2 منيا النصر) was at 31.171387, 31.696744, 6.5 km north-east of the town, so a clinic in the town was nearer دكرنس's pin (6.7 km) than its own (7.35 km) and `fileBrickForPoint` filed it in دكرنس. No place was ever filed in B188-2, so `phx_distributor_shops_to_search` ranked its shops last (tier 2), and the 146 searched on 17 Dec were searched within 5 km of the wrong centre.

Done on production 19 Dec 2026 (~19:30 Cairo), backups in schema `phoenix_crm_backup_20261219`:
- pin → 31.1151807, 31.6464212 (median of the brick's 19 geocoded pharmacy addresses), `google_geocode`, `address_text` says re-pinned 19 Dec (`menyet_el_nasr_pin_pre`).
- 28 active places 0.4–0.8 km from the new pin refiled دكرنس/كفر علام → منيا النصر: 26 Yara's, 2 on SEAT-AIF-REP-D23 (`menyet_el_nasr_places_pre`).
- the 146 `distributor_shop_candidates` of B188-2 deleted so they search again from the right centre (`menyet_el_nasr_shop_candidates_pre`); they now sit at queue positions 1–2,316. December's free suggestion and listing lookups were already 0, so the hourly job places them from 1 Jan 2027.
- on the owner's "Merge all 5": محمد محمود الشال, ضياء محمد الديسطي, احمد ناصف علي, محمود محمد رجب, مستشفى دكرنس العام each merged into the original list row (her own shorter-spelled copies archived, actor B-10). `phoenix_crm_merge_duplicate_customer` does NOT move `phoenix_crm_customer_pharmacy_links`, so her 6 links that the keeper lacked were moved first (`yara_merge_*_pre`).

**Lesson:** when captures in a town keep filing in the next brick, read that brick's centroid against its own pharmacy-address geocodes before anything else. Related: [[brick-pins-hand-corrected-2026-10-27]].
