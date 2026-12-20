---
name: hand-pins-for-nora-kamal-menoufia-1-2026-12-20
description: "20 Dec 2026: Nora Kamal (PD-0030, Pedia Menoufia 1, SEAT-PED-REP-D12) sent 23 pharmacies; 12 codes at 8 Google places pinned, shops offered 93 -> 99; Berket El Sab's catch-all point 30.638678,31.081111 and Tala's shared point 30.679352,30.940458 are never pins"
metadata:
  node_type: memory
  type: project
  originSessionId: 971366c2-6480-4eb5-a606-01f57c9df73b
  modified: 2026-12-20T15:06:20.294Z
---

On 20 Dec 2026 the owner pasted Nora Kamal Mohamed Ahmed Srour's pharmacy form (Pedia, Menoufia 1, seat SEAT-PED-REP-D12; Quesna B201-2, Tala B201-7, Shibin B201-1, Berket El Sab B201-3), then added "ص. النبوي او اميرة شبل — تلا". Same method as [[hand-pins-for-khaled-saied-pedia-gharbia-1-2026-12-20]]. Undo: `nora-rollback.sql` in session 971366c2's scratchpad.

- **Pinned (`located`, candidates settled):**
  - PS 1529241 جورج عادل, Google "Dr. George Adel Pharmacy" (her "جورج" and "جورج عادل" are this one shop): 13 doctors.
  - PS 1553205 جاسر الخنيزي, ش الزراعية, Google "صيدلية الخنيزي": 13.
  - PS 1516414 محمد صبري ابراهيم, Google "صيدلية محمد صبرى" in Berket town: 13.
  - شريف مرعى, Tanbesha: PS 1516430 (old) and PS 1574035 (الجديدة) both sat on Google's "صيدليه الدكتور شريف مرعى", so neither was offered. PS 1574035 + IS 381394 (الجديدة) were moved to Google's second listing "صيدليه د/ شريف مرعى", 190 m away. Both are now offered (1 doctor each). Which listing is the old branch is a guess.
  - IS 449827 + PS 1558642 اميره شبل رضوان ("امام النادى الرياضى تلا") went to Google's "د/وليد النبوي", because the rep wrote "النبوي او اميرة شبل". The app's own search had picked Google's "د. اميرة" at 30.679352,30.940458, but that spot is shared exactly with صيدلية سيف الدين, so it was not used. Offered to 15 doctors.
  - Mostai: IS 361384 + PS 1547385 الرحمة went to Google's "الرحمة" (beside "الدكتور عبد القادر", which matches the sheet's "بملك د عبد القادر"), and PS 1506866 + IS 387163 عبدة طلعت حماد went to Google's "الدكتور عبده". The app had put them on Quesna's general point (30.565167,31.157877). Mostai (30.6157,31.1494) is 3 km or more from all her doctors, so neither is ever offered.
  - PS 1583480 سلمى محمد الظريف, Google "د.سلمي محمد الظريف": pinned, but not offered. It stands within 300 m of the Marketing "صيدلية محمد الظريف", which is already offered to 16 doctors, and a place a person recorded wins.
- **Already offered before:** ايمن عبدالحميد, محمد حسن, ماهر غراب, المنوفية, علام (the CRM link), الجندى شبين.
- **Not pinned:**
  - رأفت, سمر, الاسعاف تلا (PS 1543902), الحرمين بركة السبع (IS 362035), عبدالحميد الجندي بركة السبع (PS 1539006): codes exist, but Google has no listing.
  - الصفاء تلا (Google: "الصفاء د سعيد أحمد حبيب"), المدينة المنورة تلا (Google has one), كارولين اسكندر, الامل تلا: no Tala sheet code.
- **Street pins, same day** (owner: "try to find the address and pin them"). Undo: `nora-street-rollback.sql`.
  - Each street was found on OpenStreetMap, then anchored to a Google place standing on it.
  - PS 1543902 الاسعاف تلا ("تلا شارع المدارس"): pinned at مسجد الشيخ محمود الشنوانى on ش المدارس, ChIJ4wRDyovT9xQR1l-xOzedb1k (30.682201, 30.943644). Offered to 15 doctors.
  - PS 1552008 عبدالحميد الجندي ("قويسنا ش تيمور بملك محروس عبدا…"): pinned at مدارس تيمور باشا, mid-street, ChIJnb5Gv2PZ9xQRasUj22UdBpA (30.553261, 31.140859). Offered to 21 doctors. This is the Quesna branch; the Berket الجديدة code PS 1539006 says only "بركة السبع شرق".
  - Shops offered went from 99 to 101.
  - Google's "د. ايمان محروس عبدالقادر" (30.5518, 31.1310) is 800 m off ش تيمور, so it was not used.
- **Left after the street search:**
  - الحرمين IS 362035 and الجندي الجديدة PS 1539006: the sheet gives only the town or "شرق", with no street.
  - رأفت and سمر: the sheet says مصطاى, which is 7 to 8 km from her Quesna doctors, and Google has neither in Quesna town.
- 🔴 **Catch-all points, never a pin:** Berket El Sab's 30.638678, 31.081111 (fid 0x14f7daa0ea0f6e07, holds الشريف, اسماء رمضان, طاهر صبرى, عباد الرحمن) and Quesna's 30.565167, 31.157877.
