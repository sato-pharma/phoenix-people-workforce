---
name: pedia-location-pins-batch-2026-12-21
description: "The 21 Dec 2026 batch pin of Pedia reps' \"Location\"-only pharmacies from their distributor-sheet address via in-page Google Maps search; counts, rules, undo file, the Google block, pinned is not offered."
metadata:
  node_type: memory
  type: project
  originSessionId: ba011a7c-c4ab-4552-aaa6-5d2ea01a86c7
  modified: 2026-12-21T12:16:22.107Z
---

21 Dec 2026, the owner said "Pin the 298" (Pedia pharmacies on reps' Phoenix CRM lists that had a code but no location). Same method as [[hand-pins-for-mohamed-ahmed-hafez-beni-suef-2026-12-21]].

**Method:** one in-page Google Maps search per code in his Chrome ("صيدلية <sheet name> <brick>" near the brick centre). A result is kept only if it passes a port of the app's `listingNamesPharmacy`, is within 5 km of the brick centre, and no other shop with that name sits more than 300 m away within 10 km. Doubtful matches are dropped by hand (e.g. "احمد و عرفة" for احمد عرفة; a Google shop already pinned under another name).

**Counts:** 345 codes behind the 298 pharmacies. 313 searched, then Google returned its "unusual traffic" page for the last 32. Stopped there, with no attempt to get round it. 98 matched, 4 dropped, 94 written as `located` in `distributor_shop_locations` (18 updated, 76 inserted, 74 candidates settled). That pinned 77 pharmacies: Pedia done went 281 → 358, Location left 298 → 221.

**Pinned ≠ offered:** Customer potential offers a sheet shop only within 1.5 km of one of the rep's validated PM clinics. 49 of the 77 were offered right after (58 of the 94 codes). Alex East got 12 pinned but only 1 offered.

**Undo:** `pedia-location-pins-undo.sql` in session ba011a7c's scratchpad (`C:\Users\satoh\AppData\Local\Temp\claude\c303958639e1f41b\ba011a7c-c4ab-4552-aaa6-5d2ea01a86c7\scratchpad\`). Report: `F:\Phoenix Workforce\Reports\Pedia pharmacies missing code or location - 21 Dec 2026 (after pinning).xlsx`.

**Second pass, same day ("try to pin them again", ~13:35–13:55 Cairo):** the block had lifted within ~30 min. One search at a time, every 2.2–3 s, stopping at the first non-JSON reply: all 215 answered with no block. The 32 unsearched codes got the original query; the 183 no-name-match codes were re-asked as name + sheet street + brick. Only 9 passed the same rules (1 of 183 retries, 8 of the 32). I dropped الزهراء بولاق (different street, 2.4 km, common name) and wrote 8 codes (`pedia-location-pins-undo-2.sql`, same scratchpad). That pinned 7 pharmacies, 5 of them offered. Location 221 → 214. **Lesson:** a second address-based query barely helps. Google just doesn't list most of these shops, so the rest needs the reps' own pins or the app's locator.

**Third pass, by ADDRESS ("pin the 214 with address", ~14:05–14:20 Cairo):** each of the 240 codes behind the 214 was searched as its sheet address + brick name, slowly, with no block. Google answers one result (a street, a village or a named area or landmark) or a list of shops. Kept only when: the result is one place; its own words, minus the town and generic words, all appear in the address (at least 2 where it has 2 or more); a landmark kind (hospital, police point and so on) appears in the address too; it isn't just the town; the address isn't just the pharmacy's name; and it's ≤ 5 km from the brick. Results: 130 lists, 30 not what the address named, 16 addresses that were only the name, 15 town only, 12 far, 4 another landmark, 3 no address, 30 kept. Dropped the Nile Corniche and a canal road (a midpoint of a long road says nothing). Wrote 28 codes (`pedia-location-pins-undo-3.sql`): 27 pharmacies, 22 offered. Location 214 → 187. 🔴 **These points are STREET or VILLAGE level, not the shop's door**: they can be a few hundred metres off, and they sit in the same `distributor_shop_locations` as `located` with no flag. Say so whenever they're counted.

**Why:** the next request to pin more will hit the same Google block and the same "why isn't it offered" question.
**How to apply:** search slowly (well under ~300 a sitting), or wait for the app's own locator when the free quota resets on 1 Jan. Explain the 1.5 km rule before anyone counts pinned as offered.
