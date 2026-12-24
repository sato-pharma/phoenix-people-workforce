---
paths:
  - "src/lib/pharmacy-register/**"
  - "src/components/pharmacy-master/pharmacy-register-*"
  - "app/(admin)/admin/pharmacy-master/**"
  - "app/api/pharmacy-register/**"
  - "app/api/cron/pharmacy-register/**"
  - "supabase/migrations/*pharmacy_register*"
  - "tests/pharmacy-register*"
---

# Module memory — Pharmacy register — one pharmacy across every distributor, and its Sato code

**Scope:** Which codes of the distributors' lists are one pharmacy, the Sato code that pharmacy gets, the nightly run that adds new codes, the pairs that wait for the Super Admin, and the Pharmacy Master screen that shows it.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules
- 🔒 **ONE PHARMACY, ONE SATO CODE, WHATEVER EACH DISTRIBUTOR CALLS IT** (owner, 24 Dec 2026: *"when we combine same ph different disrb save this pharmacy and auto generate a code for it … a sato code linking its distributor codes"*). `pharmacy_register` holds a pharmacy two or more distributors sell to, `pharmacy_register_codes` its codes. A direct-order pharmacy keeps the Sato code it has; every other gets the next `SATO-000001`. 🔴 A run never takes anything back: no code leaves its pharmacy, no Sato code moves, and two registered pharmacies become one only on the Super Admin's word. Account: `docs/agents-owner-rules.md`, "The pharmacy register".
- 🔴 **A NAME ALONE NEVER TIES A COMMON NAME, AND THE MAP CANNOT PROVE A NAME.** `judgePair` weighs the name by how many bricks elsewhere hold it (`CHANCE`, measured), then the address, a second shop of the name, a person's record and the map; under 0.99 it is asked, never tied. A sheet shop is placed on the map by searching its name, so two namesakes share a point: never use the map as proof of a name rule. Every row of a pharmacy answers to every other, so near names cannot chain. A change here is judged on production before it ships: the map kept out of the decision, then a random sample of every reason read by eye. Pinned by `tests/pharmacy-register.test.ts`.
- 🔴 **THE REGISTER IS READ BY POTENTIAL VS SALES, SO A WRONG TIE MOVES A CUSTOMER'S BOXES.** `phx_pharmacy_record_codes` gives it to `same-shop-rules.ts`. It never changes a closing, a target, a link a rep made or what a line may link.
- 🔴 **A NIGHT THAT READS FEWER THAN 60,000 PHARMACIES WRITES NOTHING** (`FEWEST_SHOPS`): a list was not read. `/api/cron/pharmacy-register`, 03:17 Cairo, worker only; by hand `runPharmacyRegister({ dryRun: true })` first. It tells nobody.
- 🔒 **ONLY THE SUPER ADMIN ANSWERS "ONE PHARMACY OR TWO"** (`customer_identity` update). An answer is kept for good and is never asked again; "two pharmacies" also stops every later run from joining them.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
