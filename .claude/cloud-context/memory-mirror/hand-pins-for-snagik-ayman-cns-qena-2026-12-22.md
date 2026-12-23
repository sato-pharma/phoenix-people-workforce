---
name: hand-pins-for-snagik-ayman-cns-qena-2026-12-22
description: "22 Dec 2026 — all 19 coded shops on Snagik Ayman's Phoenix list (CNS Qena 1, Nag Hammadi) pinned by hand: 31 codes on 20 Google places, which are shop-level and which approximate, and the Remon code left out"
metadata:
  node_type: memory
  type: project
  originSessionId: b108b681-64cd-4ee6-82b7-0c977ca3afca
  modified: 2026-12-22T14:10:17.538Z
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

## Third batch, 15:17 Cairo — the three Snagik said matter
- Snagik (pasted by the owner): only الإسراء ("في جنة سنتر"), عزت and نشأت matter; the other 7 no-code shops are to be replaced by other pharmacies. Owner: "I love it".
- 🔴 الإسراء = **IS + IS-S 407183** (ش الميناء): his own pin is ~40 m from شارع الميناء النهري and 4 of his doctors typed الاسراء at that point. IS 382675 (Dr Israa, تحسين الصحة, 516 m) is NOT it. No "جنة سنتر" exists on Google.
- عزت = **PS 1550619** (city branch, خلف بيع المصنوعات); 3 doctors typed it 95 m away. Not RM 23030425 (Awlad Negm, ~5 km).
- نشأت = the old ش العقاد branch, **PS 1502816 + RM 23030530 + EG 11764**; 40 of his doctors are within 500 m, none near the القمانة branch.
- 6 links, read back 6/6 active (undo `snagik-links3-undo.sql`). 42 of 102 PM doctors are offered at least one of the three.

## Replacements for the other 7, ~15:45 Cairo ("Find the replacements") — found, nothing written
- The 7 are old-CRM reference pharmacies (town only, no pin, no doctor link, no GPS in iReports360). Picked by CNS sales in the published Jul–Nov closings, same town, not on his list, near his doctors: Qena — عاطف جرجس (IS 431648, PS 1545134, EGP 22,187), ايناس سعد (IS 377374, PS 1507118, EG 30404), النحاس الجديدة (PS 1506979, RM 23050129, IS 374026), التوحيد (PS 1506992), ايمان صلاح (IS 421069, PS 1565779); Nag Hammadi — رامز رفعت (PS 1560705), رامى (PS 1502819). داليا صبحى left out: مساكن عثمان is 2 km from his nearest doctor.
- Side finding, not acted on: IS 371785 عزت الجديدة (ش بيع المصنوعات) and IS 403573 عادل (beside مكتبة الطلبة) look like Ibn Sina codes of his عزت and عادل عبد الواحد, filed under the Qena brick.

## The 7 added, 15:32 Cairo ("Add the 7")
- Added through the app's own `addPharmacy`, as Snagik (CN-0008; the Super Admin has no field write), by name only: no pin, no typed code (`add-seven.ts`). All 7 read back `pending`, real, `Pharmacy`, SEAT-CNS-REP-UE7.
- Their 16 codes linked with `apply-links.ts` (`links4.tsv`, undo `snagik-links4-undo.sql`): 16/16 active, confirmed, score 100, area UE7.
- 🔴 None has a location: 11 of the 13 shop codes were never looked up, and رامز (address_not_found) and رامى (another_name) were not placed. So the app offers none of them to his doctors until they are pinned. The old 7 (البرج … مايكل العجورى) are still on his list: his verb was "add" only.

## The 7 pinned, 15:39 Cairo ("Pin the 7")
- All 13 shop codes are `located` (undo `snagik-pins3-undo.sql`, evidence `pins3.tsv`).
- On Google by name: النحاس الجديدة (بورسعيد, by ميدان الجبلاوي), ايمان صلاح = "صيدلية د.ايمان" (شارع كوبري دندرة, 120 m from the General Hospital), رامز رفعت (26WR+2GG).
- Approximate: عاطف جرجس (Google's شارع الميناء النهري), ايناس سعد (مدينة العمال post office, railway side), التوحيد (ميدان الجبلاوي, ~26.1593,32.7219), رامى (Google's المرور, Nag Hammadi).
- 🔴 ميدان الجبلاوي is by بورسعيد street near the clock square (two Google addresses name it), NOT the 5P4G+V5X point noted earlier, which is about 350 m east.
- Reach: 89 of 102 PM doctors are offered one of the 7, including 16 of the 19 short of 2. The 19 stay short until Snagik links them.

## عزت and عادل's Ibn Sina codes, 15:46 Cairo ("Link عزت and عادل")
- IS + IS-S 371785 "عزت الجديدة" (ش بيع المصنوعات) → صيدلية عزت. It is the twin of PS 1550619 "خلف بيع المصنوعات نجع حمادى".
- 🔴 IS + IS-S 403573 "عادل" (بجوار مكتبة الطلبة ش المحطة) → **صيدلية المرهف**: his عادل عبد الواحد is PS 1502909, Google "صيدلية د عادل المرهف". It is NOT صيدلية عادل (PS 1502869 / RM 23030101, by the General Hospital).
- Both are pinned on their twins' places. Read back: 4/4 links active, 2/2 located (undo `snagik-links5-undo.sql`, `snagik-pins4-undo.sql`).
- Ibn Sina files both under the مدينة قنا brick (B209B-4), though the shops are in Nag Hammadi. The brick was left as it is; a move is his press.

## All 102 doctors at 2+, 16:08 Cairo (owner ~15:50: "deep audit everywhere … get pharmacies near doctors")
- The 19 short doctors each already had 8 coded, located offers. 18 had one within 310 m. Only Dr احمد عبد الرحيم فتوح's nearest was 688 m.
- 🔴 Dr فتوح's clinic is 49 m from Google's مصلحة الأحوال المدنية (ChIJI3xOuNvJ…). Pinned there: IS 447675 منار دسوقى, "امام الاحوال المدنية", which Snagik typed for him. Also pinned: ياسمين حسام الدين (IS 376326, PS 1506990, RM 23050162) and IS 420088 محمد محمود النحاس, both on their Google listings (undo `snagik-pins5-undo.sql`).
- 23 links, made as Snagik through `linkCustomerPharmacies` (`link-nearest.ts`; undo `snagik-links-nearest-undo.sql`). A typed shop came first only within 400 m, else the nearest. Farthest 385 m, 0 refused. Read back: 102/102 at 2+.
- 🔴 A loose typed-name match misfires: "ممدوح" hit نورهان ممدوح 952 m away, "خالد" hit خالد همام, "عماد" hit عماد عبد الحكيم, "وليد" hit وليد نصاري. Cap a typed preference by distance.

Same method as [[hand-pins-for-cns-ramco-shops-2026-12-18]] and [[pedia-location-pins-batch-2026-12-21]].
