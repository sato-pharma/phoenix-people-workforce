---
paths:
  - "src/lib/phoenix-crm/{pharmacy-call-rules,pharmacy-details-rules}.ts"
  - "src/lib/phoenix-crm/server/pharmacy-details.ts"
  - "src/components/phoenix-crm/{add-pharmacy,pharmacy-code-location,pharmacy-details,visit-detail-panel,visit-log-form}.tsx"
  - "supabase/migrations/*phoenix_crm_pharmacy_codes*"
  - "supabase/migrations/*phoenix_crm_add_pharmacy*"
  - "supabase/migrations/*phoenix_crm_pharmacy_visit_logged_normally*"
  - "tests/phoenix-crm-{pharmacy-calls,pharmacy-details,pharmacy-pin,pharmacy-visit-logged}.test.ts"
  - "tests/phoenix-crm-add-pharmacy*"
  - "src/lib/phoenix-crm/customer-potential-rules.ts"
  - "src/lib/phoenix-crm/server/customer-potential.ts"
  - "src/components/phoenix-crm/customer-potential.tsx"
  - "tests/phoenix-crm-customer-potential.test.ts"
---

# Module memory — Phoenix CRM — the pharmacy on a visit: its visit, adding one, its details

**Scope:** What a rep records about a pharmacy: the pharmacy visit that is logged normally with no validation, the pharmacy a doctor's visit names, the pharmacy he adds himself, and the all-or-nothing details — its name, one Pharma Overseas or Ibn Sina code and its captured location — on Add visit, the visit's write-up and Add a pharmacy.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

🔴 **`phoenix-crm` AND `phoenix-crm-visits` KEEP EVERY GLOB THEY HAD, so a pharmacy file loads all THREE** — these rules arrive IN ADDITION to Golden Rule #1, the rest of the CRM's own and the visit form's, never instead of them. The pin as a record that is never a check, and the distributor links, are `phoenix-crm`; the form's other steps, the 02:00 day and the write-up are `phoenix-crm-visits`.

- 🔒 **A PHARMACY VISIT IS LOGGED NORMALLY — NO VALIDATION, NO PLAN, NO REASON, NO APPROVAL — AND THE PHARMACY A DOCTOR’S VISIT NAMES IS A VISIT TO THAT PHARMACY** (owner, 2026-10-03: "Pharmacy don’t need a validation. It is visit is logged normally"). A `pending` pharmacy is on his list and its visits count (`20261003174346`); Add visit → **Pharmacy visit** files it on-plan (`20261003175653`); the pharmacy named on a doctor’s visit is matched by `linkNamedPharmacy` or added as `pending`, and filed as its own visit with `linked_from_visit_id`. **One box can name several** on a save with no `pharmacyDetails` key (an older screen; the screens ask for ONE since 6 Dec 2026, below) ("صيدليه التهامي، صيدليه الرحمه"): `splitNamedPharmacies` splits on commas, semicolons and “و” before the word pharmacy — never “/” (the reps’ “ص/”) or “-” (a branch) — and each name is matched, filed (`20261003202903`) and counted on its own.
- **He adds a pharmacy himself — its name, one code and its location since 6 Dec 2026 (the next bullet); only the phone is optional** — "Add a pharmacy" on the List and on Pharmacy visit, no photo, no request, no approval ("he can also add a pharmacy without any validation or without any approval"): `matchAddedPharmacy` matches the key EXACTLY (on his list → opened, Archive → refused, else added), then `phoenix_crm_add_pharmacy` (`20261003211501`) adds it `pending` under a per-territory lock; Pharmacy visit lists every pharmacy he has not dropped, validated or not. 🔴 **That linked visit is part of the doctor’s submission, never a second piece of work:** a `single` visit with no stock answers, out of the first-visit gate, the behaviour sweep, the location report and What the field heard; one pharmacy however spelled counts ONCE in the day (`pharmacyNameKey`). The five SQL reports keep `validated_at is not null` on purpose — they draw AM and PM only. Pinned by `tests/phoenix-crm-pharmacy-visit-logged.test.ts`. Account: `docs/agents-owner-rules.md`, "A pharmacy visit is logged normally".
- 🔒 **A PHARMACY'S DETAILS ARE ALL OR NOTHING — THE PHARMACY STAYS OPTIONAL, BUT ANYTHING ENTERED ABOUT ONE NEEDS ITS NAME, A CODE (PHARMA OVERSEAS "POS", IBN SINA, OR BOTH — ONE IS ENOUGH) AND ITS CAPTURED LOCATION** (owner, 6 Dec 2026: *"the pharmacy is optional but if will enter its data must enter all what I said"*; that evening: *"make me able to add either only POS or Ibn Sina, or make me able to add both"*). One rule, `pharmacyDetailsProblem` (`pharmacy-details-rules.ts`), run by Add visit step 5, by the write-up when a name is ADDED, and by the server; Add a pharmacy runs `addedPharmacyDetailsProblem`. 🔴 A pharmacy holding ONE distributor's code keeps the OTHER's box — offered, never needed (`openCodes`, worded by `pharmacyCodeAsk`); never hide it and never require it. 🔴 Never ask twice (a code he gave, an ACTIVE PS/IS distributor link and a saved pin are on file); never look the code up in front of him; never refuse a save with no `pharmacyDetails` key; refuse BEFORE the write, file AFTER it by `phoenix_crm_file_pharmacy_details`, which never moves a saved pin. Pinned by `tests/phoenix-crm-pharmacy-details.test.ts`. Account: `docs/agents-owner-rules.md`, "A pharmacy's details are all or nothing".
- 🔒 **A DIRECT-ORDER PHARMACY ON A CUSTOMER IS LINKED ONLY ONCE ITS SATO CODE IS ON IT** (owner, 13 Dec 2026: *"Without those steps, the pharmacy is not linked"*). Added by hand on Customer potential it needs only its name and captured location — never a Pharma Overseas or Ibn Sina code from the rep (`manualLinkRow` drops one sent beside the mark). Until the system matches it or the rep's manager writes its DOP code it holds its place among the four but is in no sum or count (`isPharmacyLinked`); the moment a Sato code lands, `withDeskCodes` / `deskCodeStamp` put the pharmacy's PS/IS codes from `direct_order_pharmacy_distributor_codes` on the link (`linkCodesFromDesk`). Pinned by `tests/phoenix-crm-customer-potential.test.ts`.
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
