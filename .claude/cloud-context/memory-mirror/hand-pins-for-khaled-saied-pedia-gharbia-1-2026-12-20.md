---
name: hand-pins-for-khaled-saied-pedia-gharbia-1-2026-12-20
description: "20 Dec 2026: Khaled Saied (B-170, Pedia Gharbia 1, SEAT-PED-REP-D14) sent 27 pharmacies; 14 codes at 10 Google places pinned; seat 88 -> 89 of 91 doctors with an offer, 115 -> 124 shops offered"
metadata:
  node_type: memory
  type: project
  originSessionId: d7c45351-97c7-4ae8-880c-4d91f5bb3c99
  modified: 2026-12-20T11:07:07.577Z
---

On 20 Dec 2026 the owner pasted Khaled Saied's pharmacy form (Pedia, Gharbia 1, seat SEAT-PED-REP-D14; bricks B193-1 Tanta, B70-37 Santa, B193-6 Kafr El Zayat, B193-5 Basyoun, B193-14 Shebshir, B193-M1 Qurashiya). The method was the same as [[hand-pins-for-ahmed-farag-gharbia-1-2026-12-20]], which covers the same towns for Anti Infective. Undo: `khaled-saied-rollback.sql` in session d7c45351's scratchpad.

- **Pinned (`located`, candidates settled):** these places were found by a Google Maps search in his Chrome, and each feature id was turned into a ChIJ id.
  - PS 1509336 نيرمين بلال: Google "صيدلية بلال", الجلاء.
  - PS 1544631 ايمان لطفي اسكندر: Google "د. إيمان لطفي".
  - IS 415543 + PS 1543831 الكمال: Google "صيدليات د.عبد العزيز عجوة (الكمال)", ش المرشدي. It belongs to the same chain as the الامانة already pinned on ش المديرية.
  - IS 433669 + PS 1542359 وائل الجندي الجديدة.
  - IS 360704 + PS 1559487 سعيد, Seger: Google "صيدلية د سعيد". PS 1559487 was `another_name` before.
  - IS 362246 + PS 1561609 اسماعيل النجار, Kafr Yacoub.
  - PS 1537894 احمد نصر كشك.
  - PS 1506372 محمد البنا, طلعت حرب.
  - PS 1560378 هدى اسماعيل المسلمى, Shebshir El Hessa.
  - PS 1554951 اسماء السنطه.
- **Agreement with the app's own search:** for 8 of the 14 codes, the app's own candidate search had already answered the same place. It disagreed on 6 codes: الكمال (2), كشك, النجار (2) and نيرمين بلال. Its answer for نيرمين بلال was Pyramids' place, ChIJDXQvBA7J9xQRTLaCcpXLlSk. In those 6, Google's place of the same name was used instead.
- **Proof:** the re-run went from 88 to 89 of 91 doctors with an offer, and from 115 to 124 shops offered. Doctors offered each shop: وائل الجندي 27, نيرمين بلال 26, الكمال 25, كشك 16, البنا 16, اسماء 11, سعيد 8, ايمان لطفي 7, المسلمى 1. اسماعيل النجار (Kafr Yacoub) is pinned but is beyond 1.5 km from all his clinics, so it is not offered.
- **Already offered before:** سيجر (محمود حسين سليم), البربري, الامانة, الحرية, سلام السنطة, the Santa الهلال and المدينة المنورة, and هشام غيط-بيراميدز on El Nahhas St.
- **Left, and why:**
  - البنداري: PS 1509023 already stands at Google's البندارى on الجلاء. Pinning هيثم البندارى there would put two codes of one book at one place, which hides both shops.
  - بيراميدز on الجلاء مع البحر: PS 1546537 is on Tanta's catch-all point, the same as in Ahmed Farag's note.
  - منى طلبة and السعداوي: no Google listing in Tanta. Google's only السعداوي is in Nawag.
  - On no sheet: ابو فصيلة, الكرم السنطة, عبدالقادر ابو هند (Google has it in Qurashiya), سقيطة (Google has it in Basyoun; his CRM link to it is not validated).
  - Basyoun's المدينة المنورة and الهلال: Google holds them on Basyoun's shared point 30.942185, 30.815785, or does not list them.
  - منال الشحات and ميت يزيد: not on Google.

**21 Dec 2026 re-check (he pasted the same 27 again):** nothing new on any sheet for the 8 left. Since 20 Dec he linked منى طلبة (his own CRM pharmacy) and المسلمى himself; the seat still has 124 shops offered, 84 of 91 doctors with an offer still open (down from 89 because of his links). البنداري at 1,333 m is not offered because its nearest doctor already has 30 closer offers (RECOMMENDED_PHARMACIES_MAX). A repeat paste of this list needs only the re-run, never a second pinning pass.

**21 Dec 2026, his word "pin the pharmacies that have address via google" — street pins (undo: `khaled-basyoun-rollback.sql` in session 1af34d83's scratchpad):**
- IS 361219 الهلال (sheet "ش 23يوليو بم يوسف", Basyoun) at مسجد المحطة on 23 July St, ChIJK5f_VtFL9hQRTeaDL4q2_VE (30.9396526, 30.8103333): 11 doctors, nearest 129 m. Google has no الهلال in Basyoun.
- PS 1562950 المدينة المنورة بسيون (sheet "شارع 23 يوليو بسيون") moved off Basyoun's shared point to مجلس مدينة بسيون on 23 July St, ChIJ4cjOJM5L9hQRR6JjL8kuZ2w (30.93968, 30.8161167): 11 doctors, nearest 311 m.
- PS 1516309 المدينة المنورة قرانشو (sheet: Qaransho village only) taken OFF the shared point (verdict `two_of_that_name`, no place), because alone there it would have been offered as a Qaransho shop at Basyoun city centre.
- Seat: 124 -> 126 shops offered.
- **Not street-pinned:** PS 1546537 Pyramids (sheet "شارع البحر من الجلاء") — Google's own "صيدليات بيراميدز فرع البحر" stands ON Tanta's catch-all point (30.786488, 31.000416), never a pin. PS 1556395 هيثم البنداري — sheet says only "الجلاء", his form says "آخر شارع سعيد"; Saeed St runs north–south along lon 31.0012 (no. 3 at the south end, 30.7869), so "the end" is ambiguous, and Google's other "صيدليات البنداري" (QXHP+PPR, Seger, 30.779176, 30.986871) is 1.5 km off Saeed St. Mit Yazid's sheet shops (IS 364860, IS 437684 + PS 1558246, IS 363866) carry the village name only.

**21 Dec 2026, his word "the ones have issues in location pin them on google by address" (undo: `khaled-tanta-rollback.sql`, session 1af34d83's scratchpad):**
- PS 1556395 هيثم البنداري (sheet "طنطا -الجلاء") at Google's "صيدلية البندارى 2", Q2M5+326 الجلاء, ChIJDdKmn2vJ9xQRSDIo-hfscas (30.7826746, 31.0075006) — a second Bandary listing on El Galaa, 1.3 km from PS 1509023's "صيدلية البندارى" at 24 El Galaa, so two places, no clash. 6 doctors, nearest 521 m.
- PS 1546537 عبد الفتاح منتصر بيراميدز (sheet "شارع البحر من الجلاء") inserted (it had only a candidate row) at Google's own "صيدليات بيراميدز فرع البحر", Q2P2+J52, ChIJTSxQEQDJ9xQR4WhjeYXTmJk (30.786488, 31.0004162). 27 doctors, nearest 35 m. 🔴 This IS on Tanta's catch-all spot (4 m from 30.78649, 31.00037): pinned only on his explicit word, because El Galaa, El Bahr and Saeed all start at that junction (Google listings: "أول الجلاء", "١ شارع سعيد" sit within 150 m), so the sheet street and Google's own listing agree there. Still never pin any OTHER shop there by default.
- Seat stays 126 distinct shops offered: the two new ones displaced two farther shops under the 30-per-doctor cap.

**21 Dec 2026, his own CRM pharmacy list checked for the 7 left (owner: "Check Khaled's own CRM pharmacies for the 7"):** all his Pharmacy-list rows are pending, none validated, none with a place.
- ميت يزيد: his CRM row carries **IS 361333** (link `name_audit_2026_11_13`). That code had only a CANDIDATE row (sheet "ميت يزيد", address "ميت يزيد السنطة", B70-37), so a search of `distributor_shop_locations` alone misses it — search the candidates too. The app's own suggestion (ChIJ10HRykzH9xQRt5FhrKMDwDw) is Dr Mervat Khairy Youssef in Balkim, a different village, so it was not used. Pinned at مسجد سيدي عثمان inside the village, ChIJcfmPdSW59xQRBDjeZdJIVXw (30.8537, 31.12476; Google's village point is 30.8525593, 31.1247148): 9 doctors, nearest 288 m; seat 84 -> 88 doctors with an offer, 126 -> 127 shops. Undo `khaled-mit-yazid-rollback.sql`.
- In his list with NO code: صيدلية الكرم (Google lists a "صيدلية الكرم" in Santa, 30.72655, 31.11829), صيدلية منال الشحات, صيدلية سقيطه (one pending, one dropped; Google lists "صيدليات سقيطة" in Basyoun, WRQ5+V52), and عباس ابوهند (perhaps his عبدالقادر ابو هند, not confirmed).
- Not in his list: السعداوي, ابو فصيلة.
