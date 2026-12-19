---
name: hand-pins-for-hadeer-sheet-shops-2026-12-19
description: "19 Dec 2026: 12 distributor_shop_locations rows (7 shops) for Hadeer Abdelnaser (Pedia Giza 7) pinned BY HAND from Google Maps on the owner's \"find the location … pin them so they appear in recommendations\"; Zayed الزهراء and Zayed شعلان have no sheet code and stay unoffered."
metadata:
  node_type: memory
  type: project
  originSessionId: 2dd6fdf0-56a4-4782-b683-0335d0b0c6af
  modified: 2026-12-19T17:32:46.541Z
---

The owner pasted nine pharmacies of Hadeer Abdelnaser (seat SEAT-PED-REP-GZ7, Pedia) and wrote "find the location of the pharmacies I sent to u and pin them so they appear in recommendations" (19 Dec 2026). Each was searched on Google Maps (his Chrome, own tab), the Maps feature id turned into the ChIJ place id (same conversion as [[landmark-pins-for-sheet-shops-esraa-2026-12-18]]), and written `located` in production `distributor_shop_locations`. Their `distributor_shop_candidates` were settled.

- عماد مجاهد = IS 348656 "عماد" (7 سنتر الامريكيين) at صيدلية د. عماد المجاهد, ابراج الامريكية (was `not_a_shop`).
- هيثم الجديدة = IS 338450 at Google's only Haytham in مدينة الفردوس. Moderate: PS 1511488 / IS 441403 (هيثم محمد, السوق التجاري) are the older shop and were NOT pinned there (one code per book per place).
- ابو العز = PS 1511464 + IS 347196 (Hay 6). علاء الدين = PS 1511460 + IS 345047 (Hay 6). محمود سنوسي = PS 1536879 + IS 378415 (93 Street 11); PS 1559069 (السنوسي الجديدة, Zayed) not pinned.
- سمير ثروت = PS 1511497 + IS 345821 at Google's "صيدلية سمير محمد ثروت". The app's own search had already answered that place for PS 1511497, so it was preferred over "Dr Samir pharmacy" near the Lulu Center.
- علي شعلان حدائق أكتوبر = PS 1571661 + IS 444418 at Google's صيدلية شعلان (29.9244, 30.9324), the app's own search answer. It is the شعلان Hadeer added by hand, so it folds into her link.

**Proof:** the recommender re-run for her seat went from 80 to 86 of 107 PM doctors with an offer. All six new shops are offered: عماد 25 doctors, علاء الدين 13, ابو العز 12, سنوسي 10, سمير ثروت 9, هيثم 4.

**Not offered, and why:** صيدليات الزهراء فرع الشيخ زايد (Street 33) and Shaalan Pharmacy (Hay 11, Zayed) are on no Pharma Overseas or Ibn Sina sheet, so they cannot be validated. The verified Direct Orders شعلان at Hassan Mall, Hadayek October is 3.6 km from her nearest doctor.

**Code fix, same day (owner: "Fix the شعلان codes"):** her four شعلان links had been typed as PS 1511561, which the sheet gives to علياء حامد اكتوبر. They were moved to key `manual:pharma_overseas:1571661`, PS 1571661 + IS 444418. Potential vs sales now reads شعلان's own sales; that read is held in memory for up to 5 minutes. The re-run still offers شعلان to 7 more doctors.

**Third and fourth batches, same evening (owner: "Find them" = pharmacies for the 21 doctors still without an offer).** Each pin is a sheet shop whose name matches Google's own name for a place within 1.5 km of a no-offer doctor; a weak name match was left out (مى متولى ↔ "Doctor M", هبة اللة ↔ "Dr. Heba Beverly", Zayed ساره حسين ↔ "د ساره", the two خطاب codes, the داليا جودة codes).
- Zayed (12 rows, all B206-3): IS 464149 يعقوب · PS 1511467 ابو علي · PS 1562876 + IS 427526 احمد فؤاد فوزى (Al Fouad, Beverly mall) · PS 1531913 احمد حسن · PS 1575625 جرمين فايق · IS 444576 يوسف النحاس · PS 1511609 + IS 421996 اسامة محمود (الربوة) · PS 1560441 رحاب الدهشان · PS 1555312 سامح (Galleria 40) · PS 1561417 محمد جابر.
- Hadayek El Ahram (12 rows): her eight Hadayek El Ahram clinics are filed in brick B206-2 (Abu Rawash), whose centre is 8 km north, and the shops sit in B54-40, B195-7 and B206-1, so the brick-based search never placed them. Pinned from a Maps search around the clinics: IS 429023 (Al Fouad, Army St) · PS 1534082 شريف مفتاح · PS 1555997 + IS 20106 امجد مجد الدين · PS 1569892 + IS 431343 سراج الدين · PS 1539324 اسامة رمضان · PS 1518261 حازم نعيم · PS 1544600 جورج شاكر · PS 1561755 داليا احمد (Gardenia branch) · PS 1559871 الشناوى · IS 420031 نورهان.
- Hadayek October (3 rows, B206-1): PS 1550926 ايمان السيد (Utopia mall) · IS 449225 حنا بشرى · PS 1574823 يحيى احمد يحيى.
**Proof:** the re-run went 86 → 95 (Zayed) → **104 of 107**. Left: the three Beverly Hills doctors (الندي, نظيرة, هيثم غيطة), who each already have one linked pharmacy; no PS/IS sheet shop stands within 1.5 km of them.

**Giza Pedia sweep, same evening (owner: "Sweep the Giza reps").** Before it: GZ1 (Mostafa Galal Marghany) 104/114, GZ6 (vacant since 16 Nov 2026) 47/50; GZ2, GZ3, GZ4 and GZ5 were already 100%. 16 rows pinned the same way: PS 1512977 هشام رضا (Dahshur) · IS 346595 بسيمه (Abu Ragwan) · IS 346662 + PS 1522997 احمد محمد, IS 406185 + PS 1565993 محمد احمد عبد الحميد, IS 445560 + PS 1563583 روضة صبرى (Mazghouna) · PS 1542998 محمد الضبع (Zawyet Dahshour) · IS 1532197 احمد سمير, PS 1542450 احمد عوف, PS 1543776 محمد حسن, IS 433662 + PS 1554077 مجدى الاشوح, PS 1572575 محمد هلال (Shobak El Gharbi) · PS 1511443 حسين الدش (Sanhour, GZ6). After it: GZ1 **114/114**, GZ6 49/50. Left in all of Giza: GZ6's كريستينا سامى (Ghamazah Al Kubra, El Saff, no brick; Google has no pharmacy within 1.5 km) and Hadeer's three Beverly Hills doctors. Weak matches left out: "الأمل" ↔ امل فتحى, "صفية ماهر" ↔ ماهر, "عمرو عبد الحميد" ↔ عمرو الحديثة, "د.محمد صلاح" ↔ محمود صلاح مسعود, "محمد عزام" ↔ محمود عزام, "مروه الشرقاوي" ↔ مروة ج, and Google's machine-translated "Doctor dignified" / "perches".

**Undo:** `hadeer-pins-rollback.sql`, `hadeer-shaalan-codes-rollback.sql`, `hadeer-batch3-rollback.sql`, `hadeer-batch4-rollback.sql` and `giza-batch5-rollback.sql` in session 2dd6fdf0's scratchpad.

**How to apply:** a `located` row for these codes is a hand pin, not a defect. Related: [[hand-pins-for-amr-gbr-sheet-shops-2026-12-18]].
