---
name: hand-pins-for-mai-abdelsamea-sharkia-2-2026-12-20
description: "20 Dec 2026: Mai Abdelsamea (Anti Infective Sharkia 2, SEAT-AIF-REP-D25) sent 13 pharmacies (Faqous, Kafr Saqr); 7 codes at 6 Google places pinned, shops offered 76 -> 81; Kafr Saqr's catch-all point 30.77829,31.63687 is never a pin"
metadata:
  node_type: memory
  type: project
  originSessionId: 49bff6fa-8e85-49c2-ba90-f27ef94d1375
  modified: 2026-12-20T11:13:57.623Z
---

On 20 Dec 2026 the owner pasted Mai Abdelsamea's pharmacy form (Anti Infective, Sharkia 2, seat SEAT-AIF-REP-D25; bricks B101-10 فاقوس and B100-11 كفر صقر). The method was the same as [[hand-pins-for-ahmed-farag-gharbia-1-2026-12-20]]. Undo: `mai-rollback.sql` in session 49bff6fa's scratchpad.

- **Pinned (`located`):**
  - PS 1576118 عماد-فاقوس (ش الجمهورية خلف سينما النصر) went to Google's "صيدليه عماد عادل", ChIJfV98ewAl-BQRU5DeFX84AyM. This is a moderate match: Google also has "صيدلية عماد الجديدة" 230 m away (البيروم), which was not used.
  - IS 352889 وفاء (ش الجوازات) went to Google's "صيدليه وفاء. عماره العيداروس", ش الجوازات, ChIJ85PdGuAl-BQRvwPXpKinKPE. Strong: the street matches. It was `another_name` before.
  - IS 352892 يوسف (ش فؤاد الطاروطي) went to Google's only plain "صيدلية يوسف" (عبدالقادر طه), ChIJfSftLOol-BQRz55if7Vs9mM. Moderate: the streets differ.
  - IS 352920 معالي (ش الجمهورية) went to Google's plain "صيدلية معالى", ChIJUbq5u3gl-BQRLirI5t-q3QY. Google also has "Maaly Pharmacy" (ش منصور عوض) and "معالي المجيدي". PS 1557978 and IS 372921 محمد معالي were left unpinned.
  - PS 1551568 ناجي سالم الفدادنة went to Google's "د. ناجي سالم الفدادنة", ChIJqy6_JgAl-BQRqGjYWFQbHIA. It is 3.8 km from her nearest clinic, so it is never offered to her.
  - IS 31701 + PS 1546389 الحكمة الجديدة, Kafr Saqr, went to Google's real listing at شارع المحكمة برج الزهراء, ChIJx_SyTACJ9xQR8CdSy0sqCXw. PS 1546389 moved there off the catch-all point. IS 353144 (same name, B100-M1, `not_a_shop`) was left alone.
- 🔴 **Kafr Saqr's catch-all point:** 30.7782925, 31.6368663 (fake feature ids 0x14f8276700000001:…). Google piles seven listings there. It is never a pin. It still holds PS 1505935 فوده, PS 1559226 امل, IS 350107 الشعراوى and IS 418565 ايمن. Those were not on her list and were left alone.
- **Proof:** 87 of her 87 doctors had an offer both before and after. Shops offered went from 76 to 81. Doctors offered each new pin: عماد 33, وفاء 33, يوسف 33, معالي 33, الحكمة 18.
- **Landmark pins, same day (owner: "try to find the address and pin them").** Undo: `mai-landmark-rollback.sql`.
  - الاهرام: PS 1545689 + IS 352930 (sheet: "ش القشلان امام قصر") pinned at قصر ثقافة فاقوس, ChIJX9o34rgk-BQR7gFJnNlq7_U. Now offered to 33 doctors.
  - رأفت: PS 1507782 + IS 404167 (sheet: "ش السيد حسين امام شبكة الكهربا") pinned at Google's "شركة كهرباء الخطارة" on ش السيد حسن, ChIJW5rFVrgk-BQRheYyH7s0Ewg (30.71439, 31.79701). 🔴 That listing's own address text says "next to قصر ثقافة فاقوس", 1.5 km north, so either its pin or its text is wrong. It is offered to 2 doctors (nearest 1,156 m).
  - بسمه: PS 1544852 + IS 433844 (sheet: "ش الجلاء كفر صقر", no building) pinned at برج سند, which is on ش الجلاء (ChIJy5e4A34n-BQRkQUaFxtYxHg). This is a street-level pin, not the shop's own listing. Now offered to 18 doctors.
  - Shops offered went from 81 to 84.
- **Not pinned:**
  - الحسيني: Google has a Faqous one (البيروم), but no sheet carries it.
  - الباشا: on neither. Google's is in النحاسين, 15 km away.
  - نهله النادي and بسمه (Kafr Saqr): Google has neither. بسمة عبدالحكيم PS 1544852 and IS 433844 are on the sheets.
  - المنشيه: no Faqous sheet shop has that name. IS 353112 المنشية (Abu Kebir) was already offered to 19 of her doctors.
