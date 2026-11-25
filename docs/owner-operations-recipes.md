# Owner operations — the recipes

When the owner says "validate X", "link X", "merge the copies" or "fix that record", Claude does it
itself, from the code, against production. It never does it in his Chrome, never by clicking through
a screen, and never by handing him click-by-click steps unless his message asks for steps (memory note
`when-he-says-do-it-claude-does-it-from-the-code`, 25 Nov 2026).

This file exists so that the next session starts from the recipe instead of re-reading the domain
code. **Every time an operation is done for him for the first time, add its recipe here**: the
function or route, the input shape, the ids it needs, and the read that proves it landed. Every
session reaches this file through that memory note, which the always-loaded `MEMORY.md` names.

Each recipe uses the app's own domain code (the same path a screen takes), so its checks still apply.
That means no hand `insert`/`update` for anything a route can do.

## How to run them: `scripts/owner-ops.ts`

Every recipe below is a subcommand of one committed runner. It acts as B-10 the way a route handler
builds the caller (his login row, the lifecycle gate, `createAccessContext`), and calls the same
domain function the route calls. It never goes through a screen, his browser or the spare laptop.

```bash
node --env-file-if-exists=.env.local --experimental-strip-types --experimental-specifier-resolution=node \
  --import ./tests/register-alias-loader.mjs scripts/owner-ops.ts <job> <flags>
```

- **It is a dry run unless `--apply` is on the command line.** A dry run goes through every check
  and refusal the real save has. The app's own test-account fence (`src/lib/auth/test-dry-run.ts`)
  answers each write without sending it, and the runner lists what it would have written.
  `--apply=yes`, `--aply` and a bare `apply` never write: each one is refused.
- **`--apply` refuses a tree that is behind `origin/main`.** Run it from a fresh checkout.
- 🔴 **Run `--apply` on production only when the owner's own message orders that specific job.**
  The dry run is always allowed, so run it first and read its list.
- **Every run ends with a proof read:** the employee's draft workspace (`getMarketingRequestDraftWorkspace`,
  the read behind `GET /api/marketing-requests/drafts`). Exit 2 = bad arguments; 1 = refused by
  the app; 3 = written but the proof could not be read (do not re-run: the write happened).
- `--help` lists the jobs. Pinned by `tests/owner-ops-runner.test.ts`.

## Marketing

### Link a doctor's pharmacies to an employee (Super Admin desk entry)

- **Run:** `owner-ops.ts link-doctor --body <file.json>`
- **What it calls:** `createMarketingValidationRecord` in `src/lib/marketing-requests/service.ts`. This is
  the same path `POST /api/marketing-requests/validation` and a rep's capture take.
- **Body file:** the route's exact body:

  ```json
  {
    "onBehalfOfHrId": "<the employee, e.g. PD-0028 Sahar ElGallad>",
    "customers": [{
      "customerType": "clinic",
      "existingCustomerId": "<the doctor's marketing customer id, when the employee already holds them>",
      "displayName": "<doctor, Arabic as on the CRM list>",
      "speciality": "Paediatrics",
      "crmAreaSeatId": "<seat, e.g. SEAT-PED-REP-D26>",
      "crmCustomerId": "<the Phoenix CRM customer uuid>",
      "extractedAreaName": "<area, e.g. Port said - Domiat>",
      "extractedGovernorateName": "<governorate>",
      "pharmacies": [
        { "existingPharmacyId": "<uuid>" },
        { "displayName": "<pharmacy>", "venueType": "pharmacy", "capturedAddress": "<street address>",
          "extractedAreaName": "<area>", "extractedGovernorateName": "<governorate>",
          "vendorCodes": [{ "distributorId": 17, "distributorPharmacyCode": "<code>" }] }
      ]
    }]
  }
  ```

- 🔴 **A doctor the employee ALREADY holds is never saved twice.** Since #784 the desk save joins a
  doctor she holds under the same `crmCustomerId`, and only his pharmacies are written. The runner
  announces that join. A doctor of the same NAME held under no CRM id, or under another one, is still
  minted again by the app, so the runner refuses that body. Send it with `existingCustomerId` instead.
  This is how Dr Othman El Shewehy was saved twice for Sahar ElGallad on 25 Nov 2026 (22:49 and 23:12
  Cairo). The 23:12 copy is merged into the original since then (below).
- **Distributor ids:** read `marketing_distributors` (`display_name`, never `name`). 26 Nov 2026: EGD 14,
  Ibn Sina 17, Overseas (POS) 19, Ramco 20, Sofico 21.
- **Read the dry run's writes before `--apply`.** A body naming `existingCustomerId` for a doctor whose
  `evidence_status` is not `complete` takes the "complete the customer" branch of
  `createMarketingValidationRecord`, not the venue-only one. That branch PATCHes his evidence fields
  (harmless only when they are already empty, so check `marketing_customers` first), re-stamps
  `validated_at` and its notes, and INSERTs one more identical `marketing_customer_contacts` row. After the
  save, switch off the extra contact with an audit row (Dr Othman, 26 Nov 2026: only FA892E43 stays
  active). The app does this, not the runner; the fix is in session 3f642689's hands.
- **Proof read in SQL:** `marketing_customer_pharmacies` has `active` (not `is_active`); join
  `marketing_pharmacy_distributor_codes` for the code and its `reference_status`.
- **Refusal "that pharmacy is not one you can attach":** the `existingPharmacyId` belongs to another
  seat. Send it as a new venue with its codes, then merge the old copy into it (below).
- **Proof:** the employee's workspace lists the doctor, and `pharmaciesByCustomer[<customer id>]`
  holds every pharmacy.
- First done for Dr Othman El Shewehy / Sahar ElGallad, 25 Nov 2026 (session 6c7fe3eb).
- Second, with the runner: Salah El Hol pharmacy (New Damietta) under Dr Othman for Sahar ElGallad,
  26 Nov 2026 00:06 Cairo — body with `existingCustomerId`, 4 codes all `matched`, 4 active links.

### Merge duplicate pharmacy copies

- **Run:** `owner-ops.ts merge-venues --survivor <kept id> --loser <copy id> --reason "<why: same shop, same codes>" [--employee <hr id>]`
- **What it calls:** `mergeMarketingVenue({ survivorId, loserId, reason })`, the function behind
  `POST /api/marketing-requests/venue-merge`. It moves links and requests to the survivor, switches
  the copy off and records the reason. Run it once per copy.
- **Refusal `[conflict]`:** the copy is already merged or inactive. Nothing is left to do.
- **Proof:** the workspace of every employee holding a doctor linked to either pharmacy, or of
  `--employee` if given.

### Merge a duplicate customer (a doctor saved twice)

- **Order:** merge the duplicate PHARMACY copies first (above), so both customers point at the same
  venues; then merge the customer.
- **Function:** `mergeMarketingCustomers` in `src/lib/marketing-requests/customer-merge.ts` (route
  `POST /api/marketing-requests/customer-merge`, body
  `{ "survivorId": "<kept>", "retiredId": "<copy>", "carryEvidence": false, "reason": "<why>" }`).
- 🔴 **It refuses a dev-preview session** (`assertRealSessionForDecision`: "A dev-preview session
  cannot merge two customers"). The spare's dev-auth headers are a preview session, so the spare route
  answers 403. Never work around that guard. The owner presses it himself, signed in as himself, on
  Marketing Requests → Customer Database → "Merge duplicate customers": the customer that stays, the
  customer to retire, the reason, then **Merge customers**.
- **Proof:** the copy's `marketing_customers.merged_into_customer_id` names the survivor and its
  `active` is false; the survivor's live links are unchanged.
- First needed for Dr Othman El Shewehy / Sahar ElGallad, 25 Nov 2026: the four pharmacy copies merged
  from the spare (HTTP 200 each); the doctor merge was refused (403) and left for the owner.
- 🔴 **Two customers of different kinds never merge** ("These two are different kinds of customer"):
  the screen's OK box appears, then the database refuses. Read both `customer_type`s first. The
  25 Nov desk entry was typed `doctor` (legacy, no new customer gets it) and the form's copy `clinic`,
  so the original was set to `clinic` (audit row) before the merge. A desk entry uses one of the
  form's four kinds: `hospital`, `clinic`, `account`, `other`.

### Put a map pin on a pharmacy already saved

- **Run:** `owner-ops.ts pin-pharmacy --pharmacy <id> --lat <latitude> --lng <longitude> [--employee <hr id>]`
- **What it writes:** `marketing_pharmacies.captured_latitude` / `captured_longitude` / `captured_at`, with
  `evidence_status = 'pending'`. That is the desk-entry rule for a pin without a shop photo.
  Validation and links are untouched.
- **What it refuses:** a merged, inactive or already-pinned pharmacy, and a point outside Egypt.
  The update itself only matches a pharmacy whose latitude is still empty. Egypt's latitude and
  longitude ranges overlap, so a swapped Cairo or Delta pin still passes the Egypt check: read the
  printed pin row.
- **Proof:** the pin row, then the linked employees' workspaces.

### How these were run before the runner

On 25 Nov these routes were called on the SPARE laptop's dev server with dev-auth headers
(`x-phoenix-role: Super Admin`, `x-phoenix-hr-id: B-10`, `Origin: http://localhost:3000`) through
`~/.claude/scripts/spare.ps1`. That broke whenever the spare's Wi-Fi dropped, which it did at 22:44
that night. A scratch script that fabricates a Super Admin viewer was refused by Claude Code's safety
check on 9 Oct 2026. `scripts/owner-ops.ts` is the reviewed, committed form: it reads B-10's real
login row instead of fabricating one. A new desk job becomes a new subcommand there, with its recipe here.
