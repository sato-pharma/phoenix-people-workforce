---
name: ibn-sina-split-settle-by-address-only
description: "Settling an Ibn Sina code whose IS / IS-S / IS-L accounts sit on different bricks - only the pharmacy's own address decides; \"the only selling account\" is NOT evidence"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 3381c16b-5f53-42cb-9947-79f8ab39128c
  modified: 2026-12-18T20:58:25.882Z
---

When one Ibn Sina customer code has its IS, IS-S and IS-L accounts on different bricks, move them to one brick ONLY when
the address (any of its accounts' addresses, folded) names exactly ONE of those bricks. Never pick "the brick of the only
account that sells".

**Why:** 18 Dec 2026, owner's "The 251 first" (the 251 cross-area splits, "by their address"). I first moved 57 accounts
to the brick of the only selling IS/IS-S account. A pin check showed it was wrong: in 15 of the 57, the address named the
brick the account was already on (ديروط, منفلوط, حوش عيسى, طنطا, ميت غمر…). Many IS-S rows marked `sheet-verified` sit
on the wrong town. I restored 51 from `backup_sos_map_address_20261218.ibn_sina_split_moves` and kept 6. Then I moved 46 codes
by address alone (source `owner-ruling-ibn-sina-address-2026-12-18`). The 199 left went to him as a workbook.

**How to apply:** in the address test, drop these false matches:
- a town name that is a street or road (ش اسوان, طريق قنا-سفاجا, ش الجلاء, ش مصطفى كامل);
- a surname (البراجيلى);
- a village that carries a city's name (كفر الشيخ ابراهيم);
- a name two towns share (المطرية, فيصل, المعتمدية, العدوة);
- فوه, which has two bricks in two areas (B199-9 D16 and B200-5 D17), so its split may be correct.

Also check the pin: a moved code's `distributor_shop_locations.brick_id` must match the new brick, or the hourly search
re-queues it. Related: [[sos-monthly-closing-is-the-only-sales-truth]].
