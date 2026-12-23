---
paths:
  - "src/lib/clinical-trials/**"
  - "src/components/clinical-trials/**"
  - "app/**/{clinical-trials,clinical-trials-refresh}/**"
  - "tests/clinical-trials*"
  - "supabase/migrations/*clinical_trials*"
---

# Module memory — Clinical Trials — competitor trials from ClinicalTrials.gov

**Scope:** The weekly read of the public ClinicalTrials.gov registry for each product's active ingredient and diseases, the words list, and the Clinical Trials screen in both shells.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **ASK THE REGISTRY WIDE, THEN KEEP ONLY A TRIAL WHOSE OWN TITLE, DISEASES OR DRUGS CARRY OUR WORDS** (2026-12-23). `registry-api.ts` uses its disease and treatment searches (`query.cond`, `query.intr`, unquoted), which follow synonyms: asked for the exact words it lost 35 of 96 Parkinson's trials. But it also reads "Parkinson disease" as "PD" and answers with PD-1 cancer trials, so `carriesTerm` checks each one, never the registry's derived disease tags. A name the sponsors use and we do not is added to the product's words, not to the code. Pinned by `tests/clinical-trials-watch.test.ts`.
- **A STUDY THAT ONLY BORROWS OUR INGREDIENT AS ITS YARDSTICK IS LEFT OUT** — moxifloxacin is the usual check in heart-rhythm studies. `isYardstickStudy`: another drug is given, and it is a heart-rhythm study, or healthy people take it and our ingredient is not in the title.
- **A PRODUCT'S LEAVE-OUT WORDS ARE CHECKED HERE, NEVER SENT TO THE REGISTRY, AND BEAT ITS OTHER WORDS** (owner, 2026-12-23) — tuberculosis, related mycobacteria and the eye for Dolabactin and Royafloxacin, sold for the chest: 45 trials went, no chest trial with them. They are data in `leave_out_terms`, edited on the screen, never code.
- **AN ANSWER WITH NO LIST, OR WORDS THAT FIND OVER 1,000 TRIALS, IS AN ERROR, NEVER "NO TRIALS"** — each question is asked three times; then the product keeps the trials it had, shows the reason on the screen, and the weekly heartbeat goes red.
- **A SAVE READS THE REGISTRY BEFORE IT WRITES** — words that find too much change nothing. If the registry is down the words are saved and `last_checked_at` becomes null, which means "not read with these words yet": the next read then drops the finished trials the new words do not fit. So a migration that changes words, or a change to the search, sets it null too. Every edit is in the activity log with the words before and after.
- **A FINISHED TRIAL STAYS, A RUNNING ONE NO LONGER FOUND LEAVES, AND A TRIAL OF NO PRODUCT IS DELETED** on each read.
- **THE WHOLE MARKETING DEPARTMENT SEES THIS SCREEN** (owner, 2026-12-22), through the Marketing Functions permission — read opens it (Product Manager, Group Product Manager, Marketing Manager, CEO, Super Admin) and `approve` changes the words. A Product Manager opens on their own products (the list on the login, else the line: `resolveSalesAccessScope`, never `pm_product_assignments`, which holds neither Product Manager) and can see all; the trials are public, so nothing is narrowed.
- **"NEW" IS THE REGISTRY'S OWN FIRST-POSTED DATE, AND A STATUS CHANGE IS WHAT PHOENIX SAW BETWEEN TWO READS**, each for 30 days.
- 🔴 **THE BELL RINGS FOR THREE ROLES AND FOR OUR OWN INGREDIENTS ONLY, ONCE PER TRIAL, EVENT AND PERSON; NEVER BY EMAIL** (owner, 2026-12-23: "bell for product manager group product manager and marketing manager"). `trialNews` in `rules.ts` is what counts: new in Egypt or begun there, stopped or on hold anywhere, results out. Measured over a year that is about two a month; new trials anywhere would be seven, so they stay on the screen. A Product Manager hears of their own products, the other two of all. `notify.ts` reads what is STORED, so a week that could not ring rings the next; `tests/clinical-trials-watch.test.ts` pins who, what and once.
- **THE NAMES ARE CONFIRMED BY MARKETING, PRODUCT BY PRODUCT** — `confirmed_at` is null until somebody who can edit presses Confirm or saves new words; the Group Product Manager and the Marketing Manager are asked once, by the bell. Nothing is hidden or held back meanwhile.
- **EGYPT WITH OUR INGREDIENT COMES FIRST, THEN THE REST OF EGYPT, THEN OUR INGREDIENT ABROAD** (`place`), and an Egyptian trial names its hospitals and lead researcher, as the registry prints them, inside its own row and each place once (`whoRunsItHere`). No phone or email of a researcher is read or stored.
- 🔒 **SATOSLIM IS FOLLOWED AND LACTO BASIC IS NOT** (owner, 2026-12-23: "exclude lacto basic"). Never add it back as a gap. The Head Office rule is about their SALES, and this screen shows none.
- **DISEASE TRIALS ARE THE RUNNING ONES BY COMPANIES, PLUS ANYONE'S WITH A SITE IN EGYPT; INGREDIENT TRIALS ARE ANYONE'S, RUNNING OR UPDATED IN THE LAST YEAR** — wider than that is university work on every drug, and the list stops being readable.
- **NOTHING ABOUT PHOENIX IS SENT** — a request holds public medical words only, and `readTerms` strips search syntax from what a person types.
<!-- module-memory:rules:end -->

**Memory notes (1):** `.claude/module-notes/clinical-trials.md` — open it before acting on anything this module's notes may cover.
