---
name: overture-places-is-too-wrong-for-sheet-shops
description: "Overture Maps (and HERE, TomTom) were re-measured 18 Dec 2026 as a second source for distributor sheet pharmacies and DROPPED by the owner — 22 placed of 196, 9 within 500 m. Never recommend them again without new evidence."
metadata:
  node_type: memory
  type: project
  originSessionId: e7fb75ac-2fb7-4a65-bc1a-e33b74e02d68
  modified: 2026-12-18T12:01:50.731Z
---

On 18 Dec 2026, Overture release 2026-12-16.0 (7,513 Egypt pharmacies, all from Meta) was measured against 227 Ibn Sina and Pharma Overseas pharmacies whose real spot a rep recorded (validated Marketing pharmacies with GPS). It used the app's own rules: `listingNamesPharmacy`, one shop of that name, and 5 km from the brick (`searchedFromItsTown`). The result was 22 placed of 196 asked and 9 within 500 m, with a median of 814 m. Google's name check is 86% within 500 m. The owner said "drop Overture". On 17 Dec it had already been left out (20 placed, 11 right), as the `distributor-shop-location.ts` header says.

HERE WeGo knew almost none of Amr Gbr's Damanhour shops. TomTom stores Egyptian names in English and missed الامة, عرابي and مكي, and both need an account.

Google points that sit exactly on a town's centroid (31.0424566, 30.4727503 for Damanhour) are town-level pins, not the shop.

**Why:** I recommended Overture to him after a 22-shop spot check, without reading the 17 Dec measurement in the file's own header, and that cost him a turn.

**How to apply:** before proposing any open map (Overture, OSM, HERE, TomTom) for shop pins, read the `distributor-shop-location.ts` header and this note. Measure on the known-spot set first. Related: [[landmark-pins-for-sheet-shops-esraa-2026-12-18]].
