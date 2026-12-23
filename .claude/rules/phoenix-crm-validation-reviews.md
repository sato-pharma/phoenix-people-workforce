---
paths:
  - "src/lib/phoenix-crm/google-place-rules.ts"
  - "src/lib/phoenix-crm/server/{validation-reviews,list}.ts"
  - "src/lib/phoenix-crm/server/validation-reviews/**"
  - "src/components/phoenix-crm/validation-review-queue*.tsx"
  - "app/**/validation-reviews/**"
  - "supabase/migrations/*phoenix_crm_door_name_fold_and_place_cap*"
  - "supabase/migrations/*phoenix_crm_insert_place*"
  - "tests/phoenix-crm-{refuse-validation,google-place-check,validation-review-filters}*"
---

# Module memory — Phoenix CRM — the validation review row, the admin refusal and the validate door

**Scope:** The one phoenix_crm_validation_reviews row a place has for all time and how a decision updates it, the AM-only Google check and the admin page's refuse and restore, the validate door's name fold and five-place cap, and the reviewer shown on the Decided tab.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### Moved out of `phoenix-crm` on 2026-12-19 (the validation review row and the validate door — the file split, see scripts/module-memory/modules.mjs)

- 🔴 **A PLACE HAS EXACTLY ONE `phoenix_crm_validation_reviews` ROW, FOR ALL TIME — `phoenix_crm_validation_reviews_place_idx` is UNIQUE on `place_id`** (measured 2026-10-03, on a 23505 against real data). A decision is therefore **UPDATED in place, never appended**, and `decided_at` must move with `status` or the table's own CHECK — `(status = 'pending') = (decided_at is null)` — refuses the row; putting one back to `pending` is an upsert `{ onConflict: "place_id" }` that also clears `decided_by_hr_id`, `decided_at` and `decision_note`. The history lives in `phoenix_crm_list_events` (`validation_review_rejected` · `place_retired` · `place_restored` · `validation_review_approved`), never in extra review rows. 🔴 **No source-pinned test could see this — it was caught by running the function on PRODUCTION inside a transaction raised to roll back.** Pinned by `tests/phoenix-crm-refuse-validation.test.ts`.
- 🔴 **The Google Maps check is AM-ONLY (`googleCheckApplies`), so a DOCTOR's validation is never held** — refusing one, or taking a rejection back, is the admin page's own path (`refuseValidatedPlace` / `restoreValidation`), each ending in the SAME reject or approve the automatic holds use, so the rep reads one wording either way and nothing he receives names a person (golden rule #1).
- 🔴 **THE DOOR FOLDS THE NAME TOO, AND THE FIVE-PLACE CAP NOW REACHES THE VALIDATE PATH** (audit, 2026-10-12). *"One customer, one name key"* was written about the LOADER, so `phoenix_crm_validate_customer` and `phoenix_crm_rename_customer` still compared `lower(c.name)` — 7 fold-groups / 9 live rows are ones the fold catches and `lower()` cannot, every one the same doctor with a `د.` honorific or an أ/إ/ى spelling. 🔴 **An empty fold is NEVER a key** — `phoenix_crm_fold_name` returns `''` for a name that folds away, so both functions skip the check on `v_name_key = ''` or they collide every such row onto one customer. The fences stay: it only ever **SKIPS** (`phoenix_crm:same_name` — no merge, no delete, no unique index), never widens past the SEAT, never `identityNameKey`. **And the cap:** `validate_customer` calls `phoenix_crm_insert_place` DIRECTLY and checked none — lift `add_place`'s `>= 5` verbatim, before the insert, under the error name `phoenix_crm:too_many_places`. Account: `docs/phoenix-crm-door-name-key-and-caps.md`.
- **Gap 13 was ALREADY SHIPPED — the reviewer IS shown, admin-side** (audit correction, 2026-10-12). `phoenix_crm_validation_reviews.decided_by_hr_id` is written on both branches, `server/validation-reviews.ts` resolves `decidedByName`, and the Decided tab prints `decidedByName · decidedAtText` (`validation-review-queue.tsx:227`, under `app/(admin)/admin/field-crm/validation-reviews/`). The rep's own tree names the REP deliberately — *"the customer is validated in the REP's own name, never the admin's"*, pinned at `tests/phoenix-crm-refuse-validation.test.ts:102`. **Do not go looking for this defect; there is none.**
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
