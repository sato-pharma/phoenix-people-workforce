---
name: google-pins-for-yasmeen-samy-banha-2026-12-18
description: "18 Dec 2026 - Yasmeen Samy (CNS, SEAT-CNS-REP-D11, Banha B208-1) sent 18 pharmacies; 3 shops (4 codes) pinned at Google's own listing where Google's street agreed with the sheet street."
metadata:
  node_type: memory
  type: project
  originSessionId: 5de164f1-02d5-4ee6-8bfe-c808881ac3b7
  modified: 2026-12-18T16:00:31.010Z
---

The owner pasted Yasmeen Samy's 18 Banha pharmacies on 18 Dec 2026 ("yasmeen samy cns"). Her seat is SEAT-CNS-REP-D11 (bricks B208-1 بنها, B208-10 طوخ, B208-8 كفر شكر, B208-2 أتريب).

Pinned at Google's own listing (scratchpad `ypins1-apply.sql`, undo `ypins1-rollback.sql`; none had a row before):
- خالد عواد: PO 1583039 + IS 428956, ChIJJ1UIXgDf9xQRy1_qNvRoIGY (Google street Emry Al Nouri = sheet ش امرى النورى)
- ايهاب عبدالرحمن: PO 1570333, ChIJFRQNatHf9xQRTsaSZ1Xdfj0 (كلية التجارة)
- علاء الدين: PO 1540889, ChIJV29Gv1Pf9xQR1XODtMHC0z4 (Faculty of medicine street)

Second batch ("Search HERE"): الكامل PO 1563531 - HERE "El Kamel", El Dahshan Street, 30.45628,31.18022 = sheet ش الدهشان; pinned at مسجد المحطة - بنها (ChIJd_zyRPp1WBQRmNjjHC8dnAw, 37 m), undo `ypins2-rollback.sql`. HERE has no عمر مكرم pharmacy (streets only); HERE's Al Shifaa (17 Gamil St, Banha) has no Banha sheet code.

Third batch (the owner pasted Yasmeen's own addresses; `ypins3-apply.sql` / `ypins3-rollback.sql`), all offered after: وائل سمير PO 1506008 (a Banha chain; head office برج لابوار, 15 فريد ندا) at La Poire; عمر مكرم PO 1532289 + IS 427147 at مركز كليوباترا, شارع الموقف; حسين حامد moved off Google's village-centre listing — PO 1579938 (بلتان) to مدرسه بلتان الابتدائيه المشتركه, PO 1537861 (زاوية بلتان) to مدرسة زاوية بلتان الابتدائية المشتركة رقم١.
🔴 Why حسين حامد was never offered: two Pharma Overseas codes on ONE spot fail eachBookIsOneShop (customer-potential.ts), so the sheet shop is "not validated" and dropped. Two same-book codes on one place = never offered; split them.

Fourth: العمري = PO 1569332 محمود عبدالله ابوالعلا (owner's word) at Google's own "صيدلية العمري" (ChIJ53B7BwBxWBQRa5mCBwds6L4), offered; undo `ypins4-rollback.sql`. 15 of 18 done. Left: برج مكة (Google 30.465429,31.1790422 by النساجون الشرقيون, no sheet carries the sign name), الشفا (Google's only Kafr Shukr الشفاء is in طصفا, not ش جمال عبد الناصر), شريف (ش العادلي, no sheet شريف there) — sheets name the pharmacist, so each needs the pharmacist's name.

Deliberately NOT pinned: وائل سمير (sheet says the village جمجرة, Google only has a Banha-town shop); IS 400051 سوزان سليمان بانوب; IS 347241 الكامل (ش صلاح سالم, another address).
Not on any Qalyubia PO/IS sheet: برج مكة (Google has it), العمري. The new CNS any-distributor ruling ([[cns-any-distributor-pharmacy-can-be-linked]]) would cover them once the code takes other books.

Related: [[landmark-pins-for-sheet-shops-esraa-2026-12-18]], [[hand-pins-for-amr-gbr-sheet-shops-2026-12-18]].
