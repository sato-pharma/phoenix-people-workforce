---
paths:
  - "src/lib/direct-orders/{venue-record-validation,pharmacy-validation,venue-validation-photos,field-evidence-gap}*"
  - "src/lib/venues/{distributor-address-pin,pharmacy-location-on-file}*"
  - "src/components/approvals-hub/direct-order-venue-validation-photos*"
  - "tests/{direct-order-venue-on-record,direct-order-field-evidence-gap,validated-evidence-badge}*"
  - "supabase/migrations/*address_pins*"
---

# Module memory — Direct orders — the venue validated from what Phoenix already holds

**Scope:** When a waiting direct-order venue is validated without a new capture: its customer validated in Phoenix CRM or Marketing, or its distributor code and a location on file. Also the location found from the distributor sheet's address, and how every screen words a decision Phoenix made by itself.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **A CUSTOMER VALIDATED ANYWHERE IN PHOENIX IS VALIDATED IN DIRECT ORDERS TOO, AND A PHARMACY WITH A LOCATION AND ITS IBN SINA OR PHARMA OVERSEAS CODE NEEDS NO PHOTO** (owner, 2026-12-15: "to be placed once is enough"). Two grounds, either enough: the venue's declared CRM contact is validated in Phoenix CRM or Marketing WITH photo and location, copied here as an `approved_new` claim with no decider; or the sales master holds its code in its own brick and a location is on file anywhere, kept in `record_*`, never as a claim. Runs at submit before the hold, on new evidence, and hourly (`marketing-list-check`). 🔴 Never a venue a person refused or `kept_held`, a wholesaler, a clinic for a pharmacy, a point outside its area; never re-files a venue or approves an order: SFE stays the first rung. Only door: `confirmDirectOrderPharmacyOnRecord`, which re-reads the proof. Rules `venue-record-validation.ts`; account `docs/marketing-requests-mvp.md`, "Validated once, everywhere". Pinned by `tests/direct-order-venue-on-record.test.ts`.
- 🔒 **A SHEET ADDRESS PLACES A PHARMACY ONLY WHEN TWO ANSWERS AGREE** (owner, 2026-12-15: "pin accurate location to it from its address that came in the distributor sheet"). Alone it lands 1,026 m off at the median of 116 photographed pharmacies. So: ONE Google listing of that name in its district AND the address leading within 300 m of it (28 of 116 accepted, 26 within 300 m, worst 831 m). 🔴 A location somebody took always comes first; no agreement = no pin, never the brick's centre. Asked once per customer, a "no" kept and asked again when its name, address or TOWN changes, a FAILED lookup kept nowhere; re-read by place id at 28 days (Google's 30-day limit), its copies moved with it. `src/lib/venues/distributor-address-pin.ts`. Same test.
- 🔴 **NO SCREEN NAMES A REVIEWER NOBODY HAD, OR CALLS A LOCATION ON FILE A CAPTURE** (2026-12-15: 164 claims with no decider read "field capture" by a person). A claim with no `decided_by_hr_id` reads by the system, with where (`automaticVenueDecisionMethod`); a venue on `record_*` reads "Location already on file" or "found from the distributor's address" (`field-evidence-gap.ts`) and has its own map card, only while no photo of the pharmacy taken within 200 m of it is shown. 🔴 That card never says whether a photo was taken: it once said "No photo was taken" under Marketing's photo of the shop. Never say a location comes from a rep's visits or Phoenix CRM. Same test.
- 🔴 **A PHARMACY'S LOCATION IS SEARCHED UNDER EVERY RECOGNISED CODE IT CARRIES, NEVER THE FIRST ALONE** (2026-12-15: DOP-000114 holds a Pharma Overseas and an Ibn Sina code, Marketing knew it only by the second, and nobody found it). `provenRecordCodes` tests each code by itself; the first still names the trust. Two codes whose records stand more than 1 km apart place nothing.
- 🔒 **MARKETING ALONE ALSO TAKES THE LOCATIONS CUSTOMER POTENTIAL KNOWS** (owner, 24 Dec 2026: *"if the location of the ph is here and the code then its validated no need to validate it again"*). After every place a person gave: a link added by hand and a pharmacy whose code Phoenix matched, then the address pin, last the point its sheet shop is offered at (`distributor-shop-points.ts`). 🔴 That point is Google's: its copy on a Marketing pharmacy or a venue is moved or emptied BEFORE the point is (`refreshDistributorShopLocations`), it carries no capture time, and it is never read back as a person's. 🔴 A spot Google gave to two branches places neither (`placesOfTwoShops`). Pinned by `tests/marketing-pharmacy-on-record.test.ts` and `tests/distributor-shop-location.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
