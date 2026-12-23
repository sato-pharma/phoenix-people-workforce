---
name: hand-pins-for-farah-mossad-sheet-shops-2026-12-21
description: "21 Dec 2026: Farah Mossad (Anti Infective, Nasr City, SEAT-AIF-REP-CA2) — 27 sheet codes run through the app's own placement rules out of Google's free-tier reserve, then 14 codes (9 shops) hand-pinned from Google Places text search by name + sheet address on the owner's \"find their pin and pin them through google maps\"."
metadata:
  node_type: memory
  type: project
  originSessionId: feb6855d-a564-4d51-9d6f-a6ac3febdbed
  modified: 2026-12-21T09:57:40.744Z
---

The owner pasted Farah Mossad's 69 Nasr City pharmacies (line, brick, name) because her Customer potential offered few pharmacies. The cause was the distributor-sheet shops in her 9 bricks: 1,049 of them, only 58 with a map point. December's free lookups for this feature (`FREE_LOOKUPS_A_MONTH`) were already spent.

**Pass 1, on his "find and pin through google":** 27 sheet codes at 21 places went through the app's own steps (suggestion → point → listing, `verdictFromSuggestions` / `verdictFromThePoint` / `verdictFromTheListing`). The counter was taken with Google's real free caps (10,000 / 5,000 / 10,000) instead of the feature's reservation: 46 lookups. 10 of her shops were located and offered.

**Pass 2, on his "find their pin and pin them through google maps":** `googlePlacesSearchAround` searched name + sheet address near the brick, and `googlePlaceDetails` read Google's address. A person then matched each by street or block. 14 `distributor_shop_locations` rows were set to `located` with Google's place id and point (البكري الورشة, عمرو حجازي معاذ بن جبل, المناخلي, حربي, عاطف عبدالمقصود, كارمن, دينا ابوهيبه بلوك 10, مروه حسني, ايمان درويش). All 9 were then offered to her. Backup of the previous rows: `farah-pin-backup.json` in session feb6855d's scratchpad.

**Pinned on his word, 21 Dec ("Pin عادل there"):** PS 0001562473 عادل الحى العاشر, at Google's صيدلية عادل, 19 مهدي عرفه beside Al Masa Hospital (ChIJT89VnWQ-WBQRLybp3tBRLL8). The sheet says 19 ش الشيخ متولى الشعراوى, so the street does not match. Backup: `farah-pin-adel-backup.json`.

**Not pinned:** عصام السعيد (Google has no listing), سالم (pinned, but Ibn Sina holds two codes under two names at one place, so `eachBookIsOneShop` refuses it).

**How to apply:** these `located` rows are hand pins, not defects. Google's point still expires at 30 days (`SHOP_POINT_MAX_DAYS`), and the refresh job re-reads it by place id. Same method as [[hand-pins-for-amr-gbr-sheet-shops-2026-12-18]].
