---
name: linking-a-reps-returned-pharmacy-sheet-2026-12-21
description: "How a rep's returned \"nearest pharmacies (phone)\" sheet is linked in Phoenix CRM (Sherif Medhat, 21 Dec 2026, 101 links) — as the rep through linkCustomerPharmacies, nearest first under the cap of 4, with a same-shop guard; scripts and undo list in F:\\PHX backup."
metadata:
  node_type: memory
  type: project
  originSessionId: fb1f0f5f-fee7-438c-b7ed-263462001667
  modified: 2026-12-21T19:51:17.260Z
---

On 21 Dec 2026 the owner sent each Cairo Anti Infective rep his phone sheet (doctor, the 4 nearest validated pharmacies) and told them: keep the ones you want linked, delete the rest, write a missing one beside the doctor. His word on Sherif Medhat's returned sheet: "start linking whats follow our rules". 101 links were made on 52 doctors, and Sherif went from 65 to 76 of his 79 doctors done.

- **Reading the returned sheet:** compare it cell by cell with the SENT phone sheet (same row numbers). An unchanged slot means kept, a blank slot means deleted, a different name means typed. Sherif typed over the offered names and Mahmoud typed "a / b / c" into slot 1, so read both shapes.
- **Who links:** only the territory's rep can link (`territoryForRepWrite`; the Super Admin has no field write). So the run builds the rep's own viewer (`app_auth_users` → `createAccessContext` → `resolvePhoenixCrmViewer`) and calls `linkCustomerPharmacies` with the pool's keys. `linked_by_hr_id` is therefore the rep's, and `origin` is `recommended`.
- **"Our rules":** link only what that function accepts: validated, within 1,500 m of a clinic, at most 4 per doctor (`PHARMACY_LINKS_MAX`), never twice. Over the cap, the nearest go first. A typed name on no list within reach is skipped, and the rep must add it himself at the pharmacy (name, a PS or IS code, its location).
- 🔴 **One shop under two spellings is not caught by the app.** For example "السلام خيري" and "السلام الخيري" are two CRM pharmacy records 2 m apart, and `pharmacyNamesAgree` does not fold "ال", so both would be offered and linked. The run folds "ال" and the letter variants, and treats two records within 80 m as the same shop. Where it has a choice, it keeps the record other doctors already hold.
- **Before linking, re-read the live links.** Sherif linked 79 in the app himself between 19:54 and 20:50 Cairo, after the sheet was built.
- **Files:** `F:\PHX backup\phoenix-crm-sherif-sheet-links-20261221\` holds `audit-returned.ts` (read-only audit), `link-from-sheet.ts` (dry run, then `--apply`), `new-links-undo-list.tsv` and the README. Run them from a worktree on origin/main with `node scripts/run-ts.mjs --env`. Undo is one `owner-ops.ts remove-crm-pharmacy --link <id> --apply` per link.

**Why:** the owner said he would make the reps' sheet choices land in the system. The app has no admin path to link, so the rep's own function is the only route that keeps every rule.
**How to apply:** for the next returned sheet (Mahmoud Abdelreheem, Farah Mossad, Mohamed Hamed), run the audit first, report it, then link on his word. Related: [[hand-pins-for-sherif-medhat-cairo-east-2-2026-12-20]].
