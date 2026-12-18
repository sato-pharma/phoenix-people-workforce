---
name: hand-pins-for-cns-ramco-shops-2026-12-18
description: "18 Dec 2026 — the CNS shops once refused for being Ramco-only were pinned by hand (5 codes, 4 shops) after PR 1291; which ones stayed unpinned and why"
metadata:
  node_type: memory
  type: project
  originSessionId: f5d7d7fd-39d2-4c7d-bbaf-5c602749cae2
  modified: 2026-12-18T14:54:06.360Z
---

Owner, 18 Dec 2026 ~16:20 Cairo: "we previously blocked some pharmacies because they were Ramco or Sofico. Okay, audit and find them and let's pin them." Done after PR 1291 let the CNS line link every distributor's shops ([[cns-line-links-pharmacies-of-any-distributor]]).

The audit read every session that met these shops on 17 and 18 Dec. Only CNS reps count: Aya Mamdouh is on Pedia, so her الراوي, مينا هاوس and دينا stay out, and Esraa Fotooh is on Anti Infective. Pinned in `distributor_shop_locations` from a Google Maps search, verdict `located`:
- Yassin Khalifa (SEAT-CNS-REP-AB2): شادي, ramco 3040108, 43 Port Said St, Shatby. Also محفوظ, ramco 3050110 (Ramco's name for it is "الاسرة - محفوظ", in the محطة الرمل brick, with no address), pinned at صيدلية محفوظ, 1 Gamal El-Din Yassin. That match is by town and name; it is the only محفوظ code in the brick.
- Aya Ashraf (SEAT-CNS-REP-UE2): مروة مخلوف, ramco 20070146, at Google's صيدلية مروة مخلوف عمارة الشيخ شاكر in أبو قرقاص.
- Amr Gbr (SEAT-CNS-REP-AB4): الفاروق in Delengat, ramco 9070121 and mec 724014. Both are pinned at the one Google listing, "صيدليات الفاروق بالدلنجات الفرع 1". Neither sheet gives a street.

Not pinnable: Rania's زينب برل (ramco 10010115) and الامانه (ramco 10010113) are not on Google in Desouk. Shops with no code in ANY distributor's sheet are also not pinnable: Rania's الشركات and الحمد, Aya Ashraf's اسعد, Sandy Mosheer's ايريني, Yassin's أمير, and the rest of Amr's seven. A pin needs a code.

Undo: delete those 5 (book, code_key) rows. None had a row before.
