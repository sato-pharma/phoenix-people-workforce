---
name: hand-pins-for-amr-gbr-sheet-shops-2026-12-18
description: "18 Dec 2026: 28 distributor_shop_locations rows (18 Behira shops of Amr Gbr, CNS) pinned BY HAND from a Google Maps search in his Chrome by name + street + town, on the owner's \"Save the 18 sure pins\"; 6 possible matches deliberately NOT saved."
metadata:
  node_type: memory
  type: project
  originSessionId: f5d7d7fd-39d2-4c7d-bbaf-5c602749cae2
  modified: 2026-12-18T12:33:26.504Z
---

The owner asked, for Amr Gbr's 45 pharmacies that are missing from Customer potential: "Go in Chrome and check in Google Maps, copy paste name, brick address... can you get the pins or no". He then chose **"Save the 18 sure pins"** (18 Dec 2026, about 14:30 Cairo).

**What was written** (production, verdict `located`):
- 28 codes across 18 shops, with Google's own place ID (the Maps `0x…:0x…` feature id converted to ChIJ) and its point.
- 24 `distributor_shop_candidates` rows were settled. Four codes had no queue row because their sheet address is only a town name, so they were inserted directly: PS 1513277 المتوسطة, PS 1585513 رشاد عماد الدين ايتاي, PS 1510327 and IS 357331 فؤاد شبراخيت.
- محمود ماجد's point is the shop next door (a furniture shop that Google labels "next to Dr Mahmoud Maged's pharmacy").

**Proof:** the recommender, re-run on main's code for seat SEAT-CNS-REP-AB4, went from 65 to 102 doctors with an offer, and all 18 shops appear.

**Not saved:** 6 near-name matches (الزهراء, مها غانم→محاسن غانم, الشفا, احمد عسل→ابو عسل, عمرو العدوي→عدوى, ريهام in Qleishan). Google had no pin for 14 more shops, and 7 are on no sheet.

**Undo:** `amr-pins-rollback.sql` and `amr-pins-backup.json` in session f5d7d7fd's scratchpad.

**Why:** brick B182-1 searched Damanhour from Shubrakhit (PR 1270 fixes this), and Google's free name check refused the rest.

**After PR 1270 shipped** (merge 8fc6fcf431, 14:05 Cairo): brick B182-1's stale results from the Shubrakhit-centred search were deleted so the next check searches them from their own town. That was 864 `distributor_shop_candidates` rows and 219 `distributor_shop_locations` rows (`another_name`, `far_from_brick`, `not_a_shop`), covering only shops whose address (else name) names exactly one of Damanhour or Shubrakhit. Every `located` and `not_one_shop` row was kept, including these 28. The backup is `b182-1-cleanup-backup.json` in the same scratchpad.

**Second batch, same day** (owner: "Put more effort… Do whatever you can do"). 10 codes were pinned. Amr's list went from 21 to 29 of 48, and doctors with an offer went from 102 to 104 of 105.
- At the pharmacy Google Maps shows: مروة العطار PS 1529965 (the sheet address is blank, stored as ''); عدوى PS 1516824 + IS 357792 (the same place the app's own search had answered); احمد عسل PS 1561906 at Google's "ابو عسل", about 210 m from مسجد السلام, which his address says he is behind; الشفاء Itay IS 357488 + PS 1516787 (the place the app's search had already answered); الزهراء IS 356868 at ش مدينة قونيا. The PS 1513270 at كوبري أفلاقة is another branch and was not pinned.
- At the landmark the sheet address names: المحطة IS 356907 at ميدان المحطة; سارة هيكل PS 1584241 at Damanhour Fever Hospital; خميس الشاعر PS 1530558 at ميدان النافورة.
- Google's "Khamis" and "Dr. Diab" listings were not used: both sit at Damanhour's default town point with no street.
- The undo is `amr-pins2-rollback.sql` in the same scratchpad.

**Street-only shops are left to Amr:** 11 sheet shops give only a street or area and Google doesn't have them (النيل, الامير مينا, دياب, السلطانية, عوض الشابوري, الامراء, رضا الجالي, عمرو مسعود, الامانة, احمد العشري, بلال الكبري). The owner chose "leave them for Amr" (18 Dec 2026), so they are never pinned at a street's middle. Amr adds them himself from inside each shop.

**How to apply:** a `located` row for these codes is a hand pin and is not a defect. The same method was used for Esraa's shops, see [[landmark-pins-for-sheet-shops-esraa-2026-12-18]].
