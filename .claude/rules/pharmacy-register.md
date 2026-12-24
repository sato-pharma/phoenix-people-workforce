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
- 🔒 **ONE PHARMACY, ONE SATO CODE, WHATEVER EACH DISTRIBUTOR CALLS IT** (owner, 24 Dec 2026: *"when we combine same ph different disrb save this pharmacy and auto generate a code for it … a sato code linking its distributor codes"*). `pharmacy_register` holds a pharmacy two or more distributors sell to, `pharmacy_register_codes` its codes. A pharmacy registered with a direct order keeps that Sato code; every other gets the next `SATO-000001`, and keeps it when a direct order comes later (either code finds it). 🔴 A run never takes anything back: no code leaves its pharmacy, no Sato code moves, and two registered pharmacies become one only on the Super Admin's word. Account: `docs/agents-owner-rules.md`, "The pharmacy register".
- 🔴 **A NAME ALONE NEVER TIES A COMMON NAME, AND THE MAP PARTS TWO SHOPS, NEVER JOINS THEM.** `judgePair` weighs the name by how many bricks elsewhere hold it (`CHANCE`, measured), then the address, a second shop of the name and a person's record; under 0.99 it is asked, never tied. A sheet shop is placed by searching the map for its name, so namesakes share a point (208 places hold two codes of one distributor): only a point a person stood at (`bothSeen`) counts for a pair. Every row of a pharmacy answers to every other, so near names cannot chain. 🔴 Judge a change on production by the codes PEOPLE recorded at a pharmacy, kept out of the decision, never by the map; then read a random sample of every reason. Pinned by `tests/pharmacy-register.test.ts`.
- 🔴 **THE REGISTER IS READ BY POTENTIAL VS SALES, SO A WRONG TIE MOVES A CUSTOMER'S BOXES.** `phx_pharmacy_record_codes` gives it to `same-shop-rules.ts`. It never changes a closing, a target, a link a rep made or what a line may link.
- 🔴 **A NIGHT WHOSE LISTS WERE READ SHORT WRITES NOTHING** — under 60,000 pharmacies (`FEWEST_SHOPS`), or one distributor missing over a tenth of its registered codes (`listsReadShort`). 🔴 EPDA's pharmacies list gives one code to shops of different bricks: a code that turns up in another brick is another shop (`isAnotherShopNow`). `/api/cron/pharmacy-register`, 03:17 Cairo, worker only; by hand `runPharmacyRegister({ dryRun: true })` first. It tells nobody.
- 🔒 **ONLY THE SUPER ADMIN SAYS "ONE PHARMACY" OR "TWO", OR TAKES A CODE OFF** (`customer_identity` update; `answer` and `separate` routes). An answer is kept for good and is never asked again; "two pharmacies" and "Not this pharmacy" stop every later run, a list's own renumbering included, from joining them. "One pharmacy" is refused when the two sides hold different codes of one distributor. The three writers share one lock.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
