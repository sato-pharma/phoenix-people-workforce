---
name: putting-distributor-sheet-pharmacies-on-a-reps-list
description: "Recipe (21 Dec 2026) for \"list the pharmacies missing from <rep>'s list\" and \"add them\" — the line's two books, the app's classifier, dedupe by Ibn Sina code, then owner-ops load-crm-list as waiting."
metadata:
  node_type: memory
  type: project
  originSessionId: ad30b956-1de2-4da1-bb70-29b5fde932bd
  modified: 2026-12-21T10:03:39.581Z
---

First done 21 Dec 2026 for Mohamed Hamed Salem Hamed Goda (Anti Infective, Cairo East 1, `SEAT-AIF-REP-CA3`): 255 pharmacies loaded as waiting at 12:02 Cairo, on the owner's MCQ answer "Add the 290 (Recommended)". Files and scripts: `F:\Phoenix Workforce\Reports\Mohamed Hamed - Cairo East 1 - pharmacy load files - 21 Dec 2026\` (the gap sheet beside it in Reports).

**The gap list**
- Books by line (`src/lib/venues/shop-books.ts`): Anti Infective and Pedia = Ibn Sina (IS, IS-S, IS-L) + Pharma Overseas (PS, PS-T) only; CNS alone takes every distributor (never QM / El Qema, never EPDA-Pharmacies).
- Source: `source_of_sales_customer_map` by `area_code`, `active`; keep `classifyCustomerChannel(name, code, distributor) === "pharmacy"`; drop rows with no name (124 of 2,203 in CA3).
- "On his list" = codes on his non-dropped Pharmacy rows (`phoenix_crm_pharmacy_distributor_links` active + `phoenix_crm_pharmacy_codes`) plus his doctors' `phoenix_crm_customer_pharmacy_links`. His own entries mostly carry NO code, so read their names and pins too.
- Last month on a sheet: `source_of_sales_import_rows` by the map's own codes (not by `area_code`, which a brick move re-stamps); history starts 2025-01. Priority cut = line's products on its rows AND seen since July.

**Dedupe before loading** — one shop sits under several codes/names: (1) the same Ibn Sina code number across IS / IS-S / IS-L, even when the map files them under two bricks; (2) the same name in one brick once the brick's own name and "ن.م" are removed. 290 → 258. Then drop sheet shops matching his own uncoded entries (3 here).

**The load:** `node scripts/run-ts.mjs --env scripts/owner-ops.ts load-crm-list --seat <seat> --body <json>` (dry run), then `--apply`. Rows `{listType:"Pharmacy", name, whereToFind:"<brick> — <sheet address>", note:"Distributor sheet: <codes>"}` land `pending`, origin `new`, customer_type Pharmacy, no pin, no notice to the rep. The loader skips a folded name already on the list or earlier in the file, so repeated names need the brick added.
- 🔴 Over ~200 names its PROOF read fails (`.in("name", names)` URL too long, "Bad Request" / "fetch failed", exit 3) AFTER the write: verify with SQL by seat and `created_at`.

Related: [[when-he-says-do-it-claude-does-it-from-the-code]] · [[customer-potential-daily-pictures-are-simple]]
