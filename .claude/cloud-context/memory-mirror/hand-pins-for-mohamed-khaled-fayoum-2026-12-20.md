---
name: hand-pins-for-mohamed-khaled-fayoum-2026-12-20
description: "20 Dec 2026: Mohamed Khaled (AI-0011, Anti Infective Fayoum, SEAT-AIF-REP-GZ6) sent 43 pharmacies; 20 codes at 15 Google places pinned; doctors with an offer 105 -> 114 of 115, shops offered 27 -> 42; Ibshaway's catch-all point 29.357014,30.680538 is never a pin"
metadata:
  node_type: memory
  type: project
  originSessionId: 641e4bb3-1acf-45b8-8542-3c7d6cc46168
  modified: 2026-12-20T20:05:19.296Z
---

On 20 Dec 2026 the owner pasted Mohamed Khaled Abdullah Ahmed's pharmacy form (Anti Infective, Fayoum, seat SEAT-AIF-REP-GZ6). His bricks are B125-10 Sinnuris, B191-3 Fayoum city, B125-13 Ibshaway, B125-12 Itsa and B125-M1 Sinhour. The method was the same as [[hand-pins-for-ahmed-farag-gharbia-1-2026-12-20]]. Undo: `mohamed-khaled-rollback.sql` in session 641e4bb3's scratchpad.

- **Before:** 105 of 115 PM doctors had an offer, and only 27 shops were offered. None of his 43 was among them.
- **Pinned (`located`, candidates settled), with the doctors each is now offered to:**
  - Sinnuris: IS 365596 هبه محمد حسان ("Dr Heba Hassan Pharmacy"), 20. PS 1511389 "سنورس - سنورس" ("Sinouris pharmacy"), 20.
  - Fayoum city:
    - PS 1532822 مورين كمال (old shop, beside the Ard Madrab El Arz police station), 60.
    - PS 1567127 + IS 454044 مورين الجديدة (برج درة الفيروز, Gamal Abdel Nasser St), at Google's "د مورين فرع دلة", 45.
    - PS 1521669 ماجده عبد الحميد at Google's "د.ماجدة" (محمود سعداوي St), 61. This is a moderate match. "د ماجدة محسن" is a different person, so it was not used.
    - PS 1521741 + IS 402334 الجبيلي دار الرماد, at "الجبيلي ببرج التجاريين", 59.
    - PS 1585627 حسام الدين سمير دكان الدوا (ميدان لوممبا), at Dokkan El Dawaa's main branch, 64. This is moderate: the chain has 4 branches.
    - PS 1521662 قارون ("Karoun Pharmacy"), 63.
    - PS 1521571 + IS 365427 مهدلي (Adly Yakan St), 17.
    - IS 365053 الحكمة ("hikmah pharmacy", El Sentral), 61.
    - PS 1548646 + IS 443674 محمد محمود عبدالعظيم at "د. محمد محمود" (Gamal Abdel Nasser St), 59.
    - PS 1521585 + IS 365042 المحمدية (in front of 6 October Hospital), 54.
  - Ibshaway:
    - PS 1539352 حمادة حمدى at "الجندي (د/حماده حمدي مراد الجندي)": the owner's name matches. 22 doctors.
    - PS 1539355 درويش عبد الحميد (صحتى) at "صيدلية صحتي ابشواي", 22. This is moderate. Both sheet names say صحتى, and the rep listed الجندي and صحتي as two different shops.
  - Itsa: PS 1506085 احمد البحراوى اطسا, on Omar Ibn El Khattab St, 10.
- The app's own search had answered the same Google place for قارون and عبدالعظيم but filed both as `another_name`. Its answer for البحراوي was Dokkan El Dawaa's Lotf Allah branch in Fayoum, which is wrong.
- **After:** 114 of 115 PM doctors have an offer, and 42 shops are offered.
- 🔴 **Ibshaway's catch-all point:** 29.357014, 30.680538. Google files الجمهورية, محمد عبد الحليم, المحروقى, اسامة ابو شتيت and محمد عزمى there. It is never a pin.
- **Street pins, after the owner said "you have a clear address, pin on it"** (undo `mohamed-khaled-street-rollback.sql`; shops offered 42 → 46):
  - PS 1575293 ساره سنورس (ش ناصر) at معرض سما on شارع ناصر, ChIJU8wSouB3WRQR3f2cfK-RQFw, 20 doctors.
  - PS 1521613 جيما (ش احمد حلمي بجوار موقف مصر) at the street أحمد حلمي مرزوق itself, ChIJ9cnC-Nl4WRQRH_Ej3sxpnZE, about 480 m from the Misr stand: approximate. 64 doctors.
  - PS 1505489 النيل ابشواي (ش الجمهورية) at سنتر الايمان on شارع الجمهورية, ChIJoaeJautkWRQRtQjwNCl5Hfo, 22 doctors. Not the street feature's own point: صيدليه الجندى sits on it.
  - PS 1540607 الفتح الاسلامى اطسا (ش عمر ابن الخطاب) at that street, ChIJPVZTFOV9WRQRR4DtUuziWnk, 10 doctors.
  - Neither Abu El Gheit street nor the railway street of Ibshaway is on Google or OpenStreetMap.
- **Third batch, after the owner said "try your best"** (undo `mohamed-khaled-third-rollback.sql`; shops offered 46 → 49):
  - اسلام = PS 1528817 + IS 426447 اسلام (احمد) مصطفى ("اول طريق ابشواى القاهرة"), at Google's "صيدلية دكتور اسلام احمد 2", ChIJ_1LgRuhkWRQRPBm5avGgvGI. 22 doctors. Moderate match.
  - المطافي = PS 1555365 محمد عبدالعظيم ("ش رضا امام المطافى", Ibshaway), at مسجد المطافي ChIJR82tteJlWRQR3Rzk9nPYAv0. 22 doctors. Google's own "صيدلية المطافي" is in Abu Ksah, 3 km away, so it was not used. Not pinned: PS 1547834 + IS 389418 سيدة سعد ("خلف المطافى"). Two Pharma Overseas codes at one place would hide both.
  - ابو الغيط = PS 1570031. Other sheet rows show the street is "ش ابوالغيط شرق السكة الحديد", the street الجندي (PS 1539352) is on, so it is pinned at مكتب التأمينات, 60 m from الجندي. Approximate. 22 doctors.
  - 🔴 The sheets name shops by their PHARMACIST; the rep wrote the sign. A sign name is matched only when Google's listing names the pharmacist (اسلام احمد) or the sheet address names the landmark (المطافى, ابوالغيط).
  - Left after this: المسلة and الجمهورية match 5 or more sheet shops on one street. Google has a place but nothing links it to a code for الوحدة, جيمي, جاد, المصطفى, روشتة, علاجي, عناية, الصيدلية and اكرم كمال غبريال. Found nowhere: بالاس, سوتي, ضحى, احمد حنفي, المحطة, جاكلين and دكان الدواء اطسا. In the wrong town: الشريف (Tersa) and الواحي (El Amereya). Ambiguous: الصفوة, which matches 2 sheet shops.
- **Not pinned:**
  - On Google, but on no sheet: Gemy (جيمي), الوحدة, عناية, جاد, المصطفى, الصيدلية, روشتة, علاجي/علاج, اكرم كمال غبريال, اسلام احمد.
  - Ambiguous, because المسلة is a district and many shops share it: المسلة, المطافي, الجمهورية.
  - Neither on Google nor on a sheet in his towns: الشريف (Google's is in Tersa, 5 km away), بالاس, الواحي (Google's is in El Amereya, 7 km away), سوتي, الصفوة, ضحى, احمد حنفي, المحطة, جاكلين, دكان الدواء اطسا.
