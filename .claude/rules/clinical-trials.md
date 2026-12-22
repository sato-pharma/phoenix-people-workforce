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

- 🔴 **A TRIAL IS KEPT ONLY WHEN ITS OWN DISEASES OR DRUGS CARRY OUR WORDS — THE REGISTRY'S SEARCH IS NEVER TRUSTED ALONE** (2026-12-22). ClinicalTrials.gov follows synonyms: "Parkinson disease" is also "PD", so it answered with PD-1 cancer trials. `registry-api.ts` asks named fields with `EXPANSION[Term]`, then `carriesTerm` checks every trial's own conditions, drugs and title again — never the registry's derived disease tags (50 of them put cancer under Parkinson's; "CHB", hepatitis B, came in as chronic bronchitis). `EXPANSION[None]` is case-sensitive and finds nothing. Pinned by `tests/clinical-trials-watch.test.ts`.
- **AN ANSWER WITH NO LIST, OR WORDS THAT FIND OVER 1,000 TRIALS, IS AN ERROR, NEVER "NO TRIALS"** — the product keeps the trials it had, shows the reason on the screen, and the weekly heartbeat goes red.
- **THE WHOLE MARKETING DEPARTMENT SEES THIS SCREEN** (owner, 2026-12-22), through the Marketing Functions permission — read opens it (Product Manager, Group Product Manager, Marketing Manager, CEO, Super Admin) and `approve` changes the words. A Product Manager opens on their own products (the list on the login, else the line: `resolveSalesAccessScope`, never `pm_product_assignments`, which holds neither Product Manager) and can see all; the trials are public, so nothing is narrowed.
- **"NEW" IS THE REGISTRY'S OWN FIRST-POSTED DATE, AND A STATUS CHANGE IS WHAT PHOENIX SAW BETWEEN TWO READS**, each for 30 days. The weekly read (Sunday 08:53 Cairo) tells nobody by bell or email; the owner asked for neither.
- **DISEASE TRIALS ARE THE RUNNING ONES BY COMPANIES, PLUS ANYONE'S WITH A SITE IN EGYPT; INGREDIENT TRIALS ARE ANYONE'S, RUNNING OR UPDATED IN THE LAST YEAR** — wider than that is university work on every drug, and the list stops being readable.
- **NOTHING ABOUT PHOENIX IS SENT** — a request holds public medical words only, and `readTerms` strips search syntax from what a person types.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
