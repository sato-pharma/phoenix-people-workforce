---
paths:
  - "src/lib/marketing-requests/customer-edit*"
  - "src/components/marketing-requests/customer-edit-panel*"
  - "app/api/marketing-requests/validated-customers/*/edit/**"
  - "app/api/marketing-requests/validated-customers/*/pharmacies/**"
  - "tests/marketing-customer-edit*"
---

# Module memory — Editing a marketing customer on file, and find-before-create on Save Validation

**Scope:** The Super Admin's Edit on Customer Check (name, speciality, phone, add a pharmacy by distributor code, remove one with a reason) and Save Validation attaching a pharmacy or CRM doctor already on file instead of copying it.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **SAVE VALIDATION FINDS BEFORE IT CREATES, AND A CUSTOMER ON FILE IS CHANGED ON CUSTOMER CHECK, NEVER BY SAVING IT AGAIN** (owner, 25 Nov 2026: "make the super admin able to open the customer and edit", after a second save copied Dr Othman El Shewehy and four Damietta pharmacies). A typed pharmacy whose every distributor code is held by ONE live venue the actor may reuse is attached, not copied (codes match without leading zeros, `distributorCodeMatchKey`); a desk save for a CRM doctor the employee already holds joins that customer, and so does a desk save that names him (`existingCustomerId`) with no capture of him (`isDeskAttachEntry`, 26 Nov: no re-stamped validation, no new contact). The Super Admin edits name, speciality and phone, adds a pharmacy by distributor code (the one on file, else a new one with its map pin) and removes one with a reason (links switched off, never deleted) — `src/lib/marketing-requests/customer-edit.ts`, through the same `createMarketingValidationRecord` with the server-only `attachPharmaciesOnly`, never read from a request. Pinned by `tests/marketing-customer-edit.test.ts`.
- 🔒 **THE NEW-PHARMACY CARD ON CUSTOMER VALIDATION IS CODE-FIRST** (owner, 26 Nov 2026: "It must be easier"). Distributor and code open the card; a code held by ONE venue on file offers "Use this pharmacy" (attach, never a second capture), two holders offer nothing; tapping a distributor suggestion fills an EMPTY name box only; "What is this?" is NOT asked any more (owner, 26 Nov 2026, "drop the What is this? question"): Customer Validation registers pharmacies only (`CUSTOMER_VALIDATION_VENUE_TYPE`; Nursery was switched off there since 21 Oct 2026), a nursery from an older draft is still refused, and the Direct Orders form and registry still ask, unanswered (`tests/venue-type-must-be-asked.test.ts`). One match key for the card and the save: `src/lib/marketing-requests/pharmacy-code-first.ts`. Pinned by `tests/marketing-customer-edit.test.ts`.
- 🔒 **THE DOCTOR PICKER MARKS A DOCTOR ALREADY ON FILE** (owner, 26 Nov 2026). Each CRM doctor carries `onFile` (live, unmerged `marketing_customers` with his `phoenix_crm_customer_id`, read in `loadCrmDoctorsForArea`); whose copy counts is the employee the save writes for (the on-behalf person at the desk, else the rep). The list reads "already on file" or "on file for <name>" ("already validated" until 2026-12-15; Validated now means Phoenix CRM); once picked, the desk is told only his pharmacies are written (the join above), a rep saving his own doctor is WARNED his save makes a second copy (only the desk joins), and someone else's copy is plain information. `doctorOnFileMark`/`doctorOnFileNotice` in `src/lib/marketing-requests/crm-doctor-pick.ts`. Pinned by `tests/marketing-customer-edit.test.ts`.

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
