---
paths:
  - "src/lib/marketing-requests/{crm-list-check,crm-doctor,finance-ageing}*"
  - "src/components/marketing-requests/{crm-doctor-proof,list-check,marketing-list-check,not-on-crm-list,marketing-finance-ageing}*"
  - "app/**/{list-check,finance-ageing,marketing-list-check}/**"
  - "scripts/marketing-list-check*"
  - "tests/*{marketing-list-check,marketing-finance-ageing,marketing-crm-doctor}*"
  - "supabase/migrations/*marketing_customer_list_checks*"
---

# Module memory — Marketing doctor-list check and Finance Ageing

**Scope:** Whether each validated marketing customer is on the rep's own Phoenix CRM list: the verdict, the approval flag and two photos, the hourly pass, the board and its answers. Also the Finance Ageing page of requests waiting at Finance Execution.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **THE DOCTOR-LIST CHECK FLAGS AND NEVER BLOCKS, AND IT NEVER OVERWRITES A PERSON** (owner, 2026-10-27 and 2026-11-03). `crm-list-check-rules.ts` judges every validated customer against the rep's list of his area and line: same name within one letter, the right list, within 500 m. A person's answer beats a pick, a pick beats a re-check; a typed name changes only on a person's "same doctor". Nothing here writes to Phoenix CRM or refuses a save. Full wording: `docs/agents-owner-rules.md`, "The doctor-list check".
- 🔴 **ONE LETTER IS FOR A TYPING SLIP, NOT TWO NAMES** — `NEAR_TWIN_NAMES` refuses أحمد/محمد and its kin. A different name counts only within 100 m (`DIFFERENT_NAME_SAME_PLACE_METRES`), because at 500 m almost every city customer has another doctor nearby. A brick speaks only when no distance can be read: 7.5 km apart in one brick read as proven before that.
- 🔴 **`crmListFlag` SAYS "TYPED BY HAND" ONLY ABOUT A NAME SOMEONE TYPED** — `crm_list_source = checked` has its own sentence, and `NotOnCrmListFlag`'s chip reads the flag through `crmListFlagChip`. A read of the check that fails falls back to the stored status: an approval window always opens.
- 🔴 **THE FIRST `scripts/marketing-list-check.ts --apply` WAITS FOR THE DEPLOY, AND THE HOURLY CRON FOR THE APPLY** — the old code prints "typed by hand" on any `not_on_list` row, and a pass before the apply skips his seeded answers. A nursery name (`حضان`) stays a person's question; his 2026-10-27 "leave for now" on those rows stands. The guard reads the pre-image through Postgres (`SUPABASE_DB_URL`), because the API exposes no dated schema, and refuses if any customer is missing from it; a re-run never overwrites an answer given since (`decided_state` null only).
- 🔴 **ONE ANSWER PER CUSTOMER, AND ONLY HIS NEWEST PASS SPEAKS** — `listCheckSpokesmanIndex` picks the one line that writes his own three columns, or two lines would flip him every hour and undo a person's "same doctor". `currentListCheckRows` keeps a row left behind by an older pass off the flag and the board; a pass deletes such a row only when nobody answered on it. A marketing read takes a line's name by join (`line:lines(name)`): it may not read the shared reference list, and `tests/performance-phase-3.test.ts` refuses a new read of `lines`.
- 🔴 **THE MARKETING MANAGER IS A PORTAL ROLE** — `app/(admin)/layout.tsx` sends him away before an admin page runs, so the board has its own `/employee-portals/marketing-requests/list-check` and a rule in `portal-twins.ts`. A predicate that admits him proves nothing about the door.
- 🔴 **THE DOCTOR-LIST BOARD IS ESTIMATED COST ON APPROVED REQUESTS, NEVER SALES, AND A DOCTOR'S OBJECTION STOPS AT THE MANAGERS** — readers `canReadListCheckBoard`, answers `canDecideListCheck` (SFE Manager, Super Admin). `readsDoctorObjections` withholds the objection from the Marketing Manager on the server, in the sheet too.
- 🔴 **FINANCE AGEING HAS NO EXECUTE CONTROL AND THREE READERS** (`canViewMarketingFinanceAgeing`: Super Admin, CEO, Finance Manager), never through `canAccessMarketingAdminPage`, which admits the workflow roles. A held request never appears there. A row with no recorded opening reads "about".
- 🔴 **THE REPS LIST READS THIS CHECK'S LINK** — `phoenix_crm_customer_id`, set by a pick or by this check, is what puts a request on its doctor's Reps List row (`src/lib/crm/contact-trade.ts`, 2026-11-10). A customer left at `check` waits for a person's answer on the board and shows on the Reps List only by a name match until then.
- 🔒 **IN DESK MODE A PICKED DOCTOR OR CRM PHARMACY BRINGS ITS PLACE, AS IF PASTED; FIELD MODE HAS ITS OWN RULE, NEXT** (owner, 2026-11-23). A validated doctor copies his newest live Phoenix CRM place; a pharmacy its place, else the rep's pin, validated or not (his choice). Only a copied location is ever cleared. Rule `crmCopiedPlace`; account `docs/marketing-requests-mvp.md`, "Desk mode copies the picked place". Pinned by `tests/marketing-crm-doctor-pick.test.ts`.
- 🔒 **IN FIELD MODE A DOCTOR ALREADY VALIDATED IN PHOENIX CRM IS NOT PHOTOGRAPHED AGAIN, AND EVERY APPROVER SEES THAT VALIDATION** (owner, 2026-12-15). An `active` doctor inside the saver's reach with a live place holding location AND photo: the save copies both into `marketing-evidence` as `phoenix-crm-place-<place id>.jpg`, credited to the rep, and re-runs the 4 km rule. A complete capture of his own wins. An unreadable photo refuses the save. The DOCTOR only: a pharmacy still needs its own GPS and live photo, never a doctor's. `crm-doctor-proof.ts`; account `docs/marketing-requests-mvp.md`, "A validated doctor is not photographed again". Pinned by `tests/marketing-crm-doctor-proof.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
