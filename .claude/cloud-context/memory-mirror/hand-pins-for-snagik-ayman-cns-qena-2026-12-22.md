---
name: hand-pins-for-snagik-ayman-cns-qena-2026-12-22
description: "22 Dec 2026 — all 19 coded shops on Snagik Ayman's Phoenix list (CNS Qena 1, Nag Hammadi) pinned by hand: 31 codes on 20 Google places, which are shop-level and which approximate, and the Remon code left out"
metadata:
  node_type: memory
  type: project
  originSessionId: b108b681-64cd-4ee6-82b7-0c977ca3afca
  modified: 2026-12-22T12:09:26.258Z
---

Owner, 22 Dec 2026 ~13:15 Cairo, of Snagik Ayman's (SEAT-CNS-REP-UE7) pharmacies that have a code but no location: "search everywhere … find address and pin it on Google … never come back until all these are pinned." He called "a code means a location must be found" a golden rule; it is his word for this task, not a rule in AGENTS.md.

Written to `distributor_shop_locations` as `located` (10 another_name rows updated, 21 inserted, 7 candidates settled), 13:29 Cairo time. Undo: `F:\PHX backup\phoenix-crm-snagik-sheet-links-20261222\snagik-pins-undo.sql`. Pins and evidence: `pins.tsv` beside it.
- Shop level (Google lists the shop): السروجي (PS 1502825 = "ايمان البرت", plus RM 23030513 on the same street), ثروت PS 1557390 (Awlad Negm), جيمي RM 23030429 (joins PS 1502853 already there), خميس (EG 11144, PS 1556582, RM 23030201, SF NAG306052), ريمون (EG 11213, IS 377138), علي ماهر (IS 430246, RM 23030579), علي ماهر الرحمانية PS 1556420, آمون RM 23030328, احمد PS 1568459 (Google puts it on عمر مكرم; the sheet says التحرير), الشفاء PS 1506929 in حجازة, مركز قوص (45 m from مسجد السويقه; Pharma Overseas files it under the Nag Hammadi brick, 63 km away).
- Approximate: الشعب PS 1502799 at Dr Moqbel's centre ("بجوار صيدلية الشعب"); النيل PS 1531522 at Dr Islam El-Badry's clinic ("أمام صيدلية النيل", 20 ش بنك القاهرة; the sheet says عبد السلام عارف); عادل (PS 1502869, RM 23030101) at the General Hospital; الايمان (IS 377400, PS 1502820, RM 23030406) at مدرسة التجارة; فارما (EG 11466, PS 1502806, RM 23030107) at the old mill; ماهر عبدالفتاح IS 377265 on حسني مبارك street; الاسعاف RM 23030103 on شارع الإسعاف; الهلال RM 23020101 on بورسعيد street in Farshut; تاج PS 1566918 on 23 يوليو street in Qena; الشفاء RM 23030216 at Bahgura's village point.
- 🔴 Ramco's code tells the town: route 2302 = Farshut (all 9), 2303 = Nag Hammadi (77). Google's only "صيدلية الإسعاف" is in Farshut, so it is NOT RM 23030103.
- Left out: PS 1543436 ريمون (البوسطة الجديدة). Google's one Remon listing already holds PS 1502812 "ريمون وفيق - بهجورة" (the queue placed it by name), and two Pharma Overseas codes at one place hide the shop. RM 23030515 (Remon, Bahgura, ش النقراشى) is on no map.
- Proof: 31 of 31 rows located. 15 of the 20 places are within 1.5 km of his PM doctors (43 in Nag Hammadi; تاج 46 in Qena, one more shop in reach for 16 of the 19 doctors still short of 2). Out of reach: Bahgura, Hegaza, Farshut, Rahmaniya and Awlad Negm.

## Second batch, 13:53 Cairo — codes for the 32 no-code pharmacies ("Find codes for the 32")
- 22 of the 32 linked: 59 `phoenix_crm_pharmacy_distributor_links` rows, match_band `confirmed`, source `owner_hand_2026_12_22`, B-10, area UE7 (undo `snagik-links-undo.sql`). 55 codes pinned on 25 Google places (undo `snagik-pins2-undo.sql`). Read back: 55/55 located, 59/59 active, 0 candidates waiting.
- 🔴 احمد ووليد has TWO branches: Snagik's own pin is وليد منتصر by Qena General Hospital (PS 1582370, IS 421107 linked). The main branch on ميدان سيدي عمر (PS 1543179, IS 437467, SF NAG305640) is pinned apart. Two منصور shops too: his pin is محمود منصور on المستشارين (PS 1580450); منصور ابراهيم on 26 يوليو is pinned apart.
- Pinned but NOT linked (two or more shops fit the name): الاسراء, الملاك, عزت (city branch and Awlad Negm branch), نشأت (old branch and new one in القمانة). No code anywhere: البرج, سان مارى (Google's listings are hospitals), على وعلى, شريف, الخليفه, مايكل العجورى.
- Reach: 89 of 102 PM doctors are offered at least one of the 24 new shops. All 19 doctors short of 2 already had 6 to 12 validated offers before, so none was blocked. Dishna's 3 get no new offer.
- `apply-pins.ts` now has the MEC book and filters the map read by code: the unfiltered read silently stopped at 1,000 rows.
- 14:20 Cairo: a second nearest-pharmacies sheet for his 19 short doctors, all 19 with 4 offered, in `second-sheet\` (the CNS builder, unchanged). The owner forwards it himself.

Same method as [[hand-pins-for-cns-ramco-shops-2026-12-18]] and [[pedia-location-pins-batch-2026-12-21]].
