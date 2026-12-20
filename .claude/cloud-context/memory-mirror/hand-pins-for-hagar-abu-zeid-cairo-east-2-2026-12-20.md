---
name: hand-pins-for-hagar-abu-zeid-cairo-east-2-2026-12-20
description: "20 Dec 2026: Hagar Abu zeid (Pedia Cairo East 2, SEAT-PED-REP-CA4) sent 21 pharmacies; 3 codes pinned at Google places, then 9 more pinned by their SHEET STREET ADDRESS after the owner insisted; doctors with an offer 103 -> 104 of 104, shops offered 152 -> 166"
metadata:
  node_type: memory
  type: project
  originSessionId: 9598e4e8-9d0f-4d49-9207-3ee8b80517a1
  modified: 2026-12-20T21:01:38.957Z
---

On 20 Dec 2026 the owner pasted Hagar Abu zeid's 21 pharmacies (Pedia, Cairo East 2, seat SEAT-PED-REP-CA4; bricks المرج B12-10, ابو زعبل B13-14, المرج الجديده B12-16, الجبل الاصفر B13-15, مدينة السلام B12-12, القلج B13-18, الخصوص B13-17, سبيكو B12-17, الخانكه B13-16). Same method as [[hand-pins-for-nora-kamal-menoufia-1-2026-12-20]]. Undo files: `hagar-rollback.sql` (first 3) and `street-rollback.sql` (street pins) in session 9598e4e8's scratchpad.

🔴 **The owner's word that night: "You have a clear address. Why are you not pinning based on this address?"** A coded sheet shop whose own address names a street is pinned on that street even when Google has no matching shop. I had first listed those as "Location" and not pinned them; that was wrong. Pin each at a Google feature ON that street (the street itself, a court, a hospital, a mosque). Two shops given the SAME place id merge into one sighting, so give each a distinct one.

- **Pinned at the shop's own Google place:**
  - PS 1501318 زكريا شعلان الخانكة at "صيدليه/دكتور زكريا شرف شعلان", ChIJ9Ua9RoYRWBQRyI_945Y7HsQ (18 doctors).
  - PS 1529757 + IS 422709 هانى غبريال (بين السورين) at ChIJAzuhwq0RWBQRkiE3OlFcU48 (2 doctors).
  - PS 1559301 رأفت عزبة النخل (16 ش يوسف الدحوي) at Google's "صيدلية د. رأفت", ChIJ1dfJy00UWBQRVppehlC4eB8, 12 m from that street (15 doctors).
- **Pinned by sheet street address:**
  - PS 1528042 + IS 430750 شيرين عبد الرؤف (1 ش عمر بن الخطاب, El Khusus) on Omar Ibn El Khattab street ChIJWfWI-14UWBQRxSr9382bwx4 (8 doctors).
  - PS 1551633 هدير عادل الجديدة ("بجوار المحكمة") at محكمة الخانكة الجزئية ChIJ7xMvVYkRWBQRyS8rK6nDWZc; PS 1538464 هدير عادل on Central Hospital street ChIJRTSjtI0RWBQR0EC4FZosZRo (18 doctors each).
  - IS 332418 محمد سعيد محمد الجديدة (ش المستشفى المركزى) at مستشفى الخانكة التخصصي ChIJ-y3hE84RWBQRkIPqJG0qLwc (18 doctors).
  - PS 1520242 + IS 445319 عبد الهادى محمد (ش مؤسسة الزكاة كفر الباشا) at مسجد بر الوالدين ChIJmcO-vXIRWBQRqOj36gAjV7c, ~230 m from OSM's Zakah street segment (2 doctors). Approximate.
  - IS 427979 اسامة عبدالغنى (مدينة الخلفاء الراشدين, El Khusus) at مسجد صلاح الدين ChIJfwVbYcsVWBQRAp4BjXZHGZo, 50 m from شارع الخلفاء الراشدين (16 doctors).
- **Pinned by the Sherif Medhat session (18082f2c) the same night:** PS 1565989 إبراهيم أبو ليلة, IS 334920 + PS 1505276 وائل حافظ الكبرى, PS 1524316 + IS 336315 محمد المهدى (street pin).
- **Already offered before:** احمد عبد العاطي, رأفت الجديده, محمد سعيد المرج.
- 🔴 **خالد صبحي — WITHDRAWN: I said it was held back because a person placed one of its codes (`codesPlacedByAPerson`). Wrong: no person's record holds PS 1538726 or IS 341606.** The real cause: Google's one "صيدلية د خالد صبحي" (20 طريق العزبه البيضاء, ChIJswjq0KYVWBQRhZpmILU0fAQ) held TWO Pharma Overseas branches — PS 1521451 "خالد صبحى القلج" (13ش مكه العزبة البيضاء) and PS 1538726 "خالد صبحى الجديدة" (ش الوحده المحلية) — and two codes of one book at one place under different names/addresses are two branches, so `sheetShopSightings` offers neither. The owner: "trust the code in the distributor sheet". PS 1521451 stays at Google's shop (its address matches); PS 1538726 + IS 341606 moved to الوحدة المحلية بالقلج ChIJm5gyOwATWBQRvb1Y3NUhBLc (30.1824875, 31.3525156), its sheet street. Now 1521451 → 11 doctors, the الجديدة branch → 10.
- **Codes Hagar sent later (~21:53):** IS 336160 for هيثم عقل = the sheet's "هيثم زكى الصاوى الجديدة", address only "ابوزعبل" (7 characters, so the hourly queue never searches it: it needs 8+). Pinned straight into `distributor_shop_locations` from the master row (no candidate row needed; the offer reads only that table) at Google's "صيدليه دكتور هيثم عقل" ChIJfy4c6WAPWBQRacTE-yGDuOY (30.2514252, 31.355172); offered to 13 doctors. IS 335890 for عمرو زيادة is in NO Phoenix table (not the Ibn Sina master, not one sales row), and 🔴 the owner's word was "the code is what Hagar sent — you have it": a code the rep gives is enough, so it was pinned by hand with no master row (sheet_name عمرو زيادة, brick B13-17 الخصوص, the nearest centre at 0.64 km) at Google's "صيدلية د/ عمرو زيادة", شارع مؤسسة الزكاة كفر الشرفا, ChIJ3yR2TCcUWBQR9YNmmYtOPjA (30.1419343, 31.352948); offered to 7 doctors. Its sales read nothing until Ibn Sina's file carries the code. Google's second "صيدلية عمرو زيادة" (أبو رجيله, السلام) is another branch.
- **Not pinned:**
  - No code on either sheet: العزبي (both), الكرمه (only an Ain Shams one).
  - PS 1559880 Osama (sheet address = its name) — PINNED later on the owner's "Pin it from Google" as her Sheikh Mansour branch, at Google's "صيدليات دكتور اسامه عبد الغني (محي)", ٦٦ الشيخ منصور, ChIJI67eW5cVWBQRgdMo-u9dagc (30.1519809, 31.3339854): 19 doctors, nearest 50 m. Google's other Osama branches: امتداد الشيخ منصور الخصوص (30.1475558, 31.3163697), امير شارع المرج العمومي الخصوص, المرج البحرية.
  - No usable address: IS 331327 (only "الابراهيمية"), PS 1505277 وائل حافظ (ش صلاح الدين سوق العرب, not on Google or OSM) — PINNED later on the owner's "Pin Wael from Google" as her "اسكندرية" branch, at Google's "د/وائل حافظ" (5CM7+332 السلام الغربية, ChIJi4If6-8QWBQRrH2339aVl0M, 30.1826282, 31.412648), the Wael listing nearest مساكن اسكندرية (≈0.7 km); was `not_a_shop`; 8 doctors, nearest 818 m. A judgement, not a match: no Google Wael branch names اسكندرية or صلاح الدين, PS 1533272 محمد عبد الهادى (ناصية ش على صادق, street not found).
- Her seat after: 104 of 104 doctors with a clinic get an offer; 166 distinct shops offered.
