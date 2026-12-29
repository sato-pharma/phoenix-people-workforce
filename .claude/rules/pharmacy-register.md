---
paths:
  - "src/lib/pharmacy-register/**"
  - "src/components/pharmacy-master/pharmacy-register-*"
  - "app/(admin)/admin/pharmacy-master/**"
  - "app/api/pharmacy-register/**"
  - "app/api/cron/pharmacy-register/**"
  - "supabase/migrations/*pharmacy_register*"
  - "tests/pharmacy-register*"
  - "scripts/pharmacy-register/**"
  - "docs/pharmacy-register-witnesses.md"
---

# Module memory — Pharmacy register — one pharmacy across every distributor, and its Sato code

**Scope:** Which codes of the distributors' lists are one pharmacy, the Sato code that pharmacy gets, the nightly run that adds new codes, the pairs that wait for the Super Admin, and the Pharmacy Master screen that shows it.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules
- 🔒 **ONE PHARMACY, ONE SATO CODE, WHATEVER EACH DISTRIBUTOR CALLS IT** (owner, 24 Dec 2026: *"when we combine same ph different disrb save this pharmacy and auto generate a code for it … a sato code linking its distributor codes"*). `pharmacy_register` holds a pharmacy two or more distributors sell to, `pharmacy_register_codes` its codes. A pharmacy registered with a direct order keeps that Sato code; every other gets the next `SATO-000001`, and keeps it when a direct order comes later (either code finds it). 🔴 A run never takes anything back: no code leaves its pharmacy, no Sato code moves, and two registered pharmacies become one only on the Super Admin's word or as one of the checker's surest pairs (below). Account: `docs/agents-owner-rules.md`, "The pharmacy register".
- 🔴 **A NAME ALONE NEVER TIES A COMMON NAME, AND THE MAP PARTS TWO SHOPS, NEVER JOINS THEM.** `judgePair` weighs the name by how many bricks elsewhere hold it (`CHANCE`, measured), then the address, a second shop of the name and a person's record; under 0.99 it is asked, never tied. A sheet shop is placed by searching the map for its name, so namesakes share a point (208 places hold two codes of one distributor): only a point a person stood at (`bothSeen`) counts for a pair. Every row of a pharmacy answers to every other, so near names cannot chain. 🔴 Judge a change on production by the codes PEOPLE recorded at a pharmacy, kept out of the decision, never by the map; then read a random sample of every reason. Pinned by `tests/pharmacy-register.test.ts`.
- 🔴 **THE REGISTER IS READ BY POTENTIAL VS SALES, SO A WRONG TIE MOVES A CUSTOMER'S BOXES.** `phx_pharmacy_record_codes` gives it to `same-shop-rules.ts`. It never changes a closing, a target, a link a rep made or what a line may link.
- 🔴 **A NIGHT WHOSE LISTS WERE READ SHORT WRITES NOTHING** — under 60,000 pharmacies (`FEWEST_SHOPS`), or one distributor missing over a tenth of its registered codes (`listsReadShort`). 🔴 EPDA's pharmacies list gives one code to shops of different bricks: a code that turns up in another brick is another shop (`isAnotherShopNow`). `/api/cron/pharmacy-register`, 03:17 Cairo, worker only; by hand `runPharmacyRegister({ dryRun: true })` first. It tells nobody.
- 🔒 **ONLY THE SUPER ADMIN SAYS "ONE PHARMACY" OR "TWO", OR TAKES A CODE OFF — AND, SINCE 26 DEC 2026, THE NIGHT LINKS ITS SUREST NEW PAIRS** (`customer_identity` update; `answer` and `separate` routes). An answer is kept for good and is never asked again; "two pharmacies" and "Not this pharmacy" stop every later run, a list's own renumbering included, from joining them. "One pharmacy" is refused when the two sides hold different codes of one distributor. The writers share one lock.
- 🔒 **THE CHECKER LINKS A NEW PAIR IT MARKS 0.97 AND OVER, AND NEVER ONE A PERSON READ AND LEFT OPEN** (owner, 26 Dec 2026: *"Yes, link them"*; everything below still waits). `surestPairs` hands over what this night marked, `phx_pharmacy_register_link_surest` links it, 100 a night at most, signed `phoenix-checker`. 🔴 `left_open_at` holds the 5,984 pairs read that day and not linked: both of the checker's wrong marks of 454 stood among them, so its 99.6% does not cover them, and no other pair of the same two pharmacies is linked either. Reading more pairs by hand: set `left_open_at` on what stays open. A pharmacy is linked once a night, never on a code held under another brick, and every refusal of his own answer holds. It is not a person's word: `register-sources.ts` never reads it back as one, and "Not this pharmacy" undoes it for good.
- 🔴 **NINE SOURCES SPEAK ABOUT A PAIR THAT WAITS, AND ONLY TWO OF THEM CAN TIE TWO CODES: THE CHECKER AT 0.97 AND THE DRUG AUTHORITY'S CODE** (owner, 26 Dec 2026: *"BUILD ALL 9"*). Every night `pair-witnesses.ts` gives each open question a mark from the checker (`pair-checker.ts`, taught on 9,805 pairs read one by one), what Google makes of its two addresses, and up to three rows of six public lists; "To confirm" runs from the surest down. A Drug Authority location code (GLN) in a sales file is a fact, not a witness: it ties as a person's record does and parts two codes that differ. How each was measured, and how to teach the checker again: `docs/pharmacy-register-witnesses.md`.
- 🔴 **GOOGLE IS ASKED BY ADDRESS, NEVER BY NAME, AND FOR IDS ALONE.** With the name in the search two namesakes of one town get one place almost as often as one pharmacy does. `googleAddressIds` asks for `places.id` and nothing else: one more field makes every call paid. Google finding no place in common is not shown on the card, because it is as true of most real pairs. An address is asked once (`pharmacy_register_address_places`).
- 🔴 **NOTHING OUTSIDE PHOENIX EVER FAILS THE NIGHTLY RUN OR A SALES IMPORT.** A public list that does not answer, or comes back under 60% of what is held, keeps its older rows; evidence that cannot be read leaves the pairs saved without it; `keepLocationCodes` only notes a refusal. No phone number of a public list is kept.
- 🔴 **THE CHECKER'S FEATURES AND ITS TREES GO TOGETHER**: a feature added, dropped or moved in `pairFeatures` needs the trees taught again (`tests/pharmacy-register-witnesses.test.ts` compares the counts). The read pairs name real pharmacies and stay out of this repository, which is public.
<!-- module-memory:rules:end -->

**Memory notes (2):** `.claude/module-notes/pharmacy-register.md` — open it before acting on anything this module's notes may cover.
