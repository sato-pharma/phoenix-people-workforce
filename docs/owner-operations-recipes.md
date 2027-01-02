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
- **Every run ends with a proof read** — for the marketing jobs the employee's draft workspace
  (`getMarketingRequestDraftWorkspace`, the read behind `GET /api/marketing-requests/drafts`); a job
  whose change no workspace shows reads its own rows back instead (the two merged customer rows, a
  tablet's agent trail) and says so. Exit 2 = bad arguments; 1 = refused by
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
    "onBehalfOfHrId": "<the employee, e.g. PD-0028>",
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
  This is how Dr Osman El Sherify was saved twice for PD-0028 on 25 Nov 2026 (22:49 and 23:12
  Cairo). The 23:12 copy is merged into the original since then (below).
- **`existingCustomerId` with no capture of the doctor only adds pharmacies** (`isDeskAttachEntry`,
  since 26 Nov 2026): his row, validation and contacts are left as they stand. Before that fix it
  "completed" him instead: it re-stamped his validation and added one more copy of his contact on
  every save. That is how Dr Osman got a third identical contact when Salah El Hol was linked at
  00:06; the two copies were switched off (audit rows), and one contact stands.
- **Distributor ids:** read `marketing_distributors` (`display_name`, never `name`). 26 Nov 2026: EGD 14,
  Ibn Sina 17, Overseas (POS) 19, Ramco 20, Sofico 21.
- **Proof read in SQL:** `marketing_customer_pharmacies` has `active` (not `is_active`); join
  `marketing_pharmacy_distributor_codes` for the code and its `reference_status`.
- **Refusal "that pharmacy is not one you can attach":** the `existingPharmacyId` belongs to another
  seat. Send it as a new venue with its codes, then merge the old copy into it (below).
- **Proof:** the employee's workspace lists the doctor, and `pharmaciesByCustomer[<customer id>]`
  holds every pharmacy.
- First done for Dr Osman El Sherify / PD-0028, 25 Nov 2026 (session 6c7fe3eb).
- Second, with the runner: Salah El Hol pharmacy (New Damietta) under Dr Osman for PD-0028,
  26 Nov 2026 00:06 Cairo — body with `existingCustomerId`, 4 codes all `matched`, 4 active links.

### Merge duplicate pharmacy copies

- **Run:** `owner-ops.ts merge-venues --survivor <kept id> --loser <copy id> --reason "<why: same shop, same codes>" [--employee <hr id>]`
- **What it calls:** `mergeMarketingVenue({ survivorId, loserId, reason })`, the function behind
  `POST /api/marketing-requests/venue-merge`. It moves links and requests to the survivor, switches
  the copy off and records the reason. Run it once per copy.
- **Refusal `[conflict]`:** the copy is already merged or inactive. Nothing is left to do.
- **Proof:** the workspace of every employee holding a doctor linked to either pharmacy, or of
  `--employee` if given.

### Make a pharmacy appear under an account on a manager's request form ("make this pharmacy appear for this account, as an exception")

- The form offers a customer's own links only, and Customer Validation brings by itself the pharmacies within 1,500 m,
  so a further one (up to the 4 km limit) is linked by hand. **Run** `link-doctor` (above) on behalf of the manager,
  with the account's CRM id and seat and the pharmacy's code. A shop Phoenix can place by its Ibn Sina or POS code is
  validated in the same save, although the dry run still prints it as pending.
- **A second distributor code for the same shop:** `link-doctor` with `existingCustomerId` and that code alone (it
  saves a copy), then `merge-venues` the copy into the first pharmacy: the code and the link move across. The manager
  sees one line per code and ticks each one that should count.
- First done 24 Dec 2026 for PD-0031's Nasr City account: POS 1550738, then Ibn Sina 422612.

### Correct a customer's name on the marketing request form ("fix the spelling")

- **Run:** `owner-ops.ts rename-marketing-customer --customer <marketing customer id> --name "<the whole new name>"`,
  a dry run first. It calls `updateMarketingCustomerDetails` (the Customer Check page's edit) and sends the speciality
  and phone on file back as they are, because that edit writes all three.
- 🔴 **The rep's list holds its own copy of the name**: a customer from Phoenix CRM needs `rename-crm-customer` too
  ("Rename a doctor on a rep's list", below). Neither one reaches the other.
- **Proof:** the name read back, then the owner's request form listing it.
- First done 24 Dec 2026 for the same account.

### Finish a customer whose doctor is already validated in Phoenix CRM ("he is already validated in phoenix crm")

- **Run:** `owner-ops.ts finish-crm-proof --customers <MKT-HCP code[,code...]>` — a dry run first, then the same line
  with `--apply`. It prints each customer as completed, waiting or refused with the reason, then opens the owner's
  request form as the proof. Exit 3 means at least one named customer was not completed.
- **Function:** `completeCustomersFromCrmProof` in `src/lib/marketing-requests/crm-doctor-completion.ts`. It runs the
  form's own save as the customer's OWNER, never as B-10: a desk save (`link-doctor`) skips the Phoenix CRM proof.
- The hourly `marketing-list-check` pass does this by itself, so the job is only for "now". "Not ready" means he
  already has a photo, no linked Phoenix CRM doctor, rejected, or a second copy of a doctor that owner already holds.
  His pharmacies do not matter here: each is validated by its location and its Ibn Sina or POS code, or its own photo.
- **Done this way first:** عمرو دربيل محمد and حسام الطباخ محمد (AI-0030), 15 Dec 2026: both
  `evidence_status` complete, their 3 pharmacy links `system_validated`, the photo credited to AI-0029.

### Validate a Direct Orders venue Phoenix already knows ("he is already validated", "it has a code and a location")

- **Nothing to run:** the hourly `marketing-list-check` pass does it, and so does raising an order on the venue.
  `validateDirectOrderVenuesOnRecord({ dryRun: true, venueIds: [<id>] })` in
  `src/lib/direct-orders/venue-record-validation-service.ts` answers whether it would, writing nothing.
- **An empty answer names no reason, so read the venue:** a nursery needs its Phoenix CRM contact declared
  (`crm_contact_id`) and that doctor validated with a photo; a pharmacy needs a code the sales master holds in the
  venue's own brick, and a location on file. A venue a person refused or kept held is never validated this way.
- **Marketing pharmacies that should be in Direct Orders:** `scripts/sync-marketing-venues-to-direct-orders.ts`.

### Merge a duplicate customer (a doctor saved twice)

- **Run:** `owner-ops.ts merge-customers --survivor <kept customer id> --retired <copy id> --reason "<why: same doctor, same mobile, same pharmacy>"`
  — a dry run first (the merge runs inside a rolled-back transaction and prints what it would move),
  then the same line with `--apply`. It acts as the owner through a real session, so
  `assertRealSessionForDecision` passes the way it does on his screen; never through the spare.
- **Order:** since 26 Nov 2026 the merge folds the same distributor code on a second venue copy by
  itself (`linksFoldedByCode`), so the pharmacy copies no longer have to be merged first for the
  customer to hold each shop once. The duplicate VENUE stays on file until `merge-venues` folds it.
- **Function:** `mergeMarketingCustomers` in `src/lib/marketing-requests/customer-merge.ts` (route
  `POST /api/marketing-requests/customer-merge`, body
  `{ "survivorId": "<kept>", "retiredId": "<copy>", "carryEvidence": false, "reason": "<why>" }`).
- 🔴 **It refuses a dev-preview session** (`assertRealSessionForDecision`: "A dev-preview session
  cannot merge two customers"). The spare's dev-auth headers are a preview session, so the spare route
  answers 403. Never work around that guard; the runner above is a real session, not a way round it.
- 🔴 **The screen's button cannot be pressed from the app's browser pane.** It asks "are you sure?"
  in a browser OK box, and the pane closes that box unanswered, so no request is sent: pressed twice
  on 26 Nov 2026 (رضا سليمان), production unchanged both times. Use the runner.
- **Done this way first:** رضا سليمان (Anti Infective hospital, Alex East, A-10), the copy
  9D1B5FFF into D3B1021F, 26 Nov 2026 02:12 Cairo: 1 link folded by code, 1 contact and 1 Direct Orders
  venue moved, the 2 requests already on the row that stays.
- **Proof:** the copy's `marketing_customers.merged_into_customer_id` names the survivor and its
  `active` is false; the survivor's live links are unchanged.
- First needed for Dr Osman El Sherify / PD-0028, 25 Nov 2026: the four pharmacy copies merged
  from the spare (HTTP 200 each); the doctor merge was refused (403) and left for the owner.
- 🔴 **Two customers of different kinds never merge** ("These two are different kinds of customer"):
  the screen's OK box appears, then the database refuses. Read both `customer_type`s first. The
  25 Nov desk entry was typed `doctor` (legacy, no new customer gets it) and the form's copy `clinic`,
  so the original was set to `clinic` (audit row) before the merge. A desk entry uses one of the
  form's four kinds: `hospital`, `clinic`, `account`, `other`.

### Take a pharmacy off a customer (one shop held twice)

- **Run:** `owner-ops.ts remove-customer-pharmacy --customer <customer id> --pharmacy <the copy's pharmacy id> --reason "<why it comes off>"`
  — a dry run first, then the same line with `--apply`. One pharmacy per run.
- **What it calls:** `removePharmacyFromMarketingCustomer` in `src/lib/marketing-requests/customer-edit.ts`,
  the Customer Check page's "Remove". Every live link from that customer to that pharmacy is switched
  off (never deleted), the reason goes into the link's notes and one audit row. Adding the pharmacy back
  switches the same row on again. A request already raised on it keeps its target.
- **Finding the customers that hold one shop twice:** two live links on one customer, on two different
  venue copies, whose codes are the same code at the same distributor
  (`phx_marketing_code_match_key`). Keep the copy with the shop photo and the higher validation; take the other off.
- **Done this way first, 26 Nov 2026 02:53 Cairo:** six customers, seven links (احمد محمد عبدالفتاح,
  د.مصطفي قلش twice, ربى نصير, سيد البلاطي, صدر امبابة, ياسر جمعة المصري). The duplicate venues
  themselves are still on file; folding them is `merge-venues`.
- 🔴 **Same code, different name is NOT a copy.** د.سيد البلاطي holds "جميلة" and "ريهام" under one Ibn Sina
  code (348325), and جميلة's code row was already switched off: a code typed against the wrong shop,
  left for the owner.
- **Proof:** the run reads the customer's live pharmacies back; the link's `active` is false.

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

### Put a brick's map point in the right town

Not a runner job yet. First used 25 Dec 2026 on six bricks.

- **Where it is:** `geo_locations`, `source_type = 'brick_centroid'`, `source_key` = the brick id. Every page that
  names a brick from a location reads it (CRM Master, a rep's capture, direct orders, outstation, Territory
  Management).
- **Find the right town from the company's own data first:** the addresses in `source_of_sales_customer_map` under
  that brick, the other bricks of its block, and Ibn Sina's own territory and governorate in
  `source_of_sales_import_rows.raw_row`. Then ask Google for the name WITH the district ("المعصرة بلقاس"), never the
  bare name: the bare name is what went wrong. A master name can be a misspelling (تكلا is نكلا).
- **When no place of that name is in the brick's area, the area is wrong, not the point.** Leave the point, say so, and
  let the owner decide the move: it re-stamps every unlocked month's sales.
- **Check before writing:** `standsInAnotherArea` (`src/lib/sales/normalizer/brick-centroids.ts`) must say false for the
  new point, and no other brick may hold the exact same coordinate, or both leave the Territory map.
- **Write:** save the whole old rows to a file, then `saveBrickPin({ brickId, lat, lng, placedByHrId: null })`
  (`src/lib/territory-management/service.ts`). It is stored as a hand-placed point, which no job replaces, and
  Territory Management reads it as "Confirmed by a person".
- **What it does not do:** a customer already filed under the brick stays there. List them, never move them.
- **Proof:** read the rows back, then `loadBricksInForce()` for those ids. Other pages follow within ten minutes.

## Direct Orders

### Change a venue's distributor code ("exchange the EGD code with 1559824")

- **Run:** `owner-ops.ts replace-venue-codes --pharmacy <direct_order_pharmacies id> --codes "PS:0001559824[,EG:142410]"`
  — a dry run first, then the same line with `--apply`. "My venues" in Direct Orders are
  `direct_order_pharmacies` (by `created_by_hr_id`), not the marketing venues.
- **What it calls:** `replaceDirectOrderPharmacyCodes` in `src/lib/direct-orders/service.ts`, the
  pharmacy registry's code edit (`PUT /api/direct-orders/pharmacies/registry`). The list is the venue's
  WHOLE set after the run: a code left out comes off. Verification is not touched. One audit row.
- **Write the code as the distributor's list holds it** — read `source_of_sales_customer_map`
  (`distributor_code`, `customer_code`). POS (`PS`) codes carry leading zeros: 1559824 is `0001559824`.
  The dry run prints the brick and area each code resolves to; "not on the distributor's customer list"
  means the code is wrong or not padded.
- 🔴 **One venue may hold a code** (unique `distributor_code, customer_code`), and the app deletes the
  old codes BEFORE it inserts the new ones. The runner refuses a code another venue holds before anything
  is written. When the holder is a dead copy (switched off, rejected), free it there first with
  `--codes none` (refused on an active venue), then run the swap.
- **Why it matters:** a rep who picks a code from the distributor list lands her order on whichever venue
  holds that code. B-12's orders for حمزة السيد اللبودي kept landing on its rejected copy and
  being held, five months running, because the copy still held the POS code.
- **Done this way first, 6 Dec 2026:** PS 0001559824 freed from the rejected copy `9b7de695-…`, then
  set on the live حمزة السيد اللبودي الجديدة -بدون سموم `8be9d2b6-…` in place of EGD 142410.

## Expenses

### Petrol went up: what should the per-km rate be ("did petrol change", "what does the fuel rate become")

- **Where:** Admin → Outstation Policy (`/admin/outstation/policy`), the card "Petrol price and the fuel rate": petrol 92
  on the day the rate was set and now, the rate that matches, and what matching costs a month. The three rules are under
  it; "Everyone else" is the rule named `Medical Rep` in the database.
- **Read it from the code:** `loadFuelPriceView(await getOutstationPolicies())` (`src/lib/outstation/fuel-price-watch.ts`)
  in a one-off `.ts` run with `node scripts/run-ts.mjs --env`. Ask the two pages now, writing and telling nothing:
  `checkFuelPrice({ dryRun: true })`.
- **The rate is his decision.** On his word, with the figure, save it through `updateOutstationPolicies` (`src/lib/outstation/service.ts`), every rule he
  named; the date it was set moves by itself. It applies to claims calculated after the save.
- **The job is red (`phoenix-fuel-price-watch`):** its detail names the page. A page that changed its layout is a fix in
  `src/lib/outstation/fuel-price.ts` against a saved copy; never let one page count alone, and never answer a refusal by
  pretending to be a browser.
- **A decision the pages dated late or wrongly:** correct the row in `fuel_price_decisions` (`effective_on` is its key).

### Reject an expense claim ("reject it", "ارفضها")

- **Run:** `owner-ops.ts reject-expense --claim <claim number> --reason "<what the employee reads>"`, dry run
  first, then the same line with `--apply`. One claim per run.
- **What it does:** the Expense Approvals Reject press itself (`decideDeskClaims`, `src/lib/outstation/approvals/decide.ts`):
  the claim's own version, the in-payroll lock, the audit row and the employee's notice (in-app, Telegram and
  push — never email; a local run's push says "OneSignal is not configured" and the in-app notice still lands).
  The reason is shown to the employee on the claim, so write it for her.
- **A dry run ends "refused"** by design: the fence holds the write back, so the desk's own re-read finds the
  claim unchanged. The listed writes are the reading.
- **Proof:** the claim re-read through the desk — `rejected`, with the decided time and the comment.
- **First run:** 28 Nov 2026, claims 368 and 399 of AI-0013 (the same ticket uploaded as two legs).
  An email about it, when he asks for one, goes from production (`railway run`) through the HR reply
  composer's own code, after he approves the exact text.

### Approve a District Manager's claim WITH the allowance the work rule took ("approve it as an exception")

- **Only on his own order, for the one claim he names.** Plain Approve pays the cut figure, and Reduce cannot go above
  the claim, so the allowance is put back first. Never offer it.
- **Two steps of the app, in a one-off `.ts`** (`node scripts/run-ts.mjs --env`, as B-10, with
  `installOwnerOpsDryRunFence` from `scripts/lib/owner-ops-fence.ts` before any other import for the dry run):
  1. `updateManagerExpenseAsAdmin(id, owner, {}, { expectedRevision })` (`src/lib/outstation/service.ts`), the trip
     edit with nothing changed: it puts back the policy's allowance, and the morning pricing never writes over it.
  2. Re-read the claim with `loadDeskClaims`, stop unless the total is the one expected, then `decideDeskClaims`
     with `approve`, that revision and a comment that says it is an exception.
- **Proof:** the request reads `accepted_by_admin` with its allowance, and `outstation_expenses` holds one row for it,
  `Approved`, with its payout month.
- **First run:** 1 Jan 2027, claim 440 of B-119: EGP 180 became 305, paid in January 2027.

### Approve a claim he had rejected ("the ones I rejected because of the photos, approve them")

- **Only on his own order, for the claims his words cover.** Read each claim's rejection reason first
  (`outstation_expense_requests.approval_reason`) and its failed checks: a claim with another fault than the one he
  named is put to him, never approved with the rest. Never offer this yourself.
- **Run:** `owner-ops.ts approve-rejected-expense --claim <claim number> --reason "<the note kept on the claim>"`, dry
  run first, then the same line with `--apply`. One claim per run.
- **What it does:** the History row's Approve (`decideDeskClaims`): in full, the claim's own version, and refused once
  the payout month's payroll has its second part confirmed or is published. Nobody is notified.
- **Proof:** the claim re-read through the desk, approved and waiting for its payroll, or held with the reason.

## Leave

### Close the HR approver's own leave that waits on himself ("I already accepted this")

First run 27 Nov 2026, on the owner's "B-10 is the system administrator account and the one who approves".
It closed 8 of his own requests (28 Jul to 23 Nov 2026) that the CEO had approved and that still waited on
the HR step assigned to him: all approved and paid, 6 days in total. New requests no longer wait: the rule
runs by itself the moment management approves (`.claude/rules/time-off.md`).

- **Run:** `node --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs --env-file=.env.local scripts/vacation-complete-own-hr-steps.ts`
  lists them; add `--apply` to close them. Emails are skipped on a local run.
- **Function:** `completeOwnHrStep` (`src/lib/vacation/service.ts`); the rule is `ownPendingHrStep`
  (`approval-flow.ts`). It approves through `applyVacationDecisionSequential`, the path his own click runs.
- **Proof:** each request reads `status` approved, `hr_decision_by_hr_id` B-10, its HR step approved, one
  `hr_own_request_auto_acknowledged` event; no `pending_hr` request has an HR step assigned to its own sender.

### Reject a leave request, or change its type and approve it ("reject one, make the other annual and accept it")

First run 5 Dec 2026: VAC-0883 (a compensatory day whose "event photo" was a hiring poster) rejected, and
VAC-0938 (a sick day whose "note" was a handwritten medicine list) changed to annual and approved.

- **Run:** a throwaway script in a worktree, with `--env-file-if-exists=.env.local` and the alias loader, as B-10:
  `createAccessContext({ hrId: "B-10", loginId: "B-10", role: parseRoleStrict("Super Admin"), source: "session" })`.
- **Reject:** `decideVacationRequest(access, { requestId, decision: "reject", decisionComment })` — a reason is
  required. It decides his HR step through the same path as his click.
- **Change the type and approve:** `updateVacationRequestAsAdmin(access, { requestId, vacationType, dayPart,
  startDate, endDate, status: "approved", notes })` — the Super Admin's manual record update; it re-prices the
  request against the new type's balance. The unanswered manager steps stay `pending` on an approved request,
  and no queue shows them (queues read the request's status). The type is never changed by an employee's
  resubmit: a wrong type is this, or a new request.
- **Proof:** the request reads `status` rejected/approved and `hr_decision_by_hr_id` B-10, with one
  `approval_hr_rejected` or `admin_updated` event. Emails are skipped on a local run.

### Free a leave that is stuck although every step is approved ("fix the stuck leave")

First run 25 Dec 2026: VAC-0930 had all three steps approved and still read `pending_hr`, because an edit form opened
before the approval saved its old status over it. The form cannot do that any more (`adminEditStatus`).

- **Find:** `v2_vacation_requests` with `status like 'pending%'` and no `v2_vacation_approval_steps` row still
  `pending`. Read `v2_vacation_request_events` and `audit_logs` first: they name what moved it.
- **Run:** `updateVacationRequestAsAdmin(access, { requestId, status: "approved", … })` as B-10, with the request's own
  type, day part, dates and notes, dry run first. Only when HR's own step is already approved.
- **Proof:** the request reads `approved`, one `admin_updated` event, no new notice, and the search above finds none.

## Hiring documents

### File a joiner's papers ("put them in her records")

First run 30 Nov 2026, on the owner's "these are [PD-0043] hiring documents put them in her records" with six
photos. Four were filed for PD-0043: graduation certificate, birth certificate, criminal record and the labour
registration certificate (Kaab Elamaal). Her National ID front and back were already on file from 19 Nov, so they
were left alone.

- **Run:** `owner-ops.ts file-hiring-documents --employee <HR id> --body <file.json>` (dry run first, then `--apply`).
- **Body:** `{"documents":[{"document":"Birth certificate","files":["<photo path>"],"mode":"scan"}]}`. `document` is
  the checklist's own label. `mode` is `scan` (the colour scanner pass that makes one PDF) or `add` (file another
  copy next to one already on file).
- **Function:** `attachHiringDocumentFiles` (`src/lib/hiring-documents/`), the Hiring Documents screen's own upload.
  It writes the PDF to the `hiring-documents` bucket, ticks the checklist row "submitted" and writes the audit row.
- **What it refuses:** a paper already on file, unless the body says `add`. A file type the screen would refuse.
- **Proof:** the run reads back each stored file (name and size) and its checklist tick.

### Save what the papers say ("extract the needed data for the hiring package")

Same first run. From the photos it saved PD-0043's Arabic name and social insurance number, which were the only gaps
blocking her contract, Form 1 and Form 6. It also saved her birthplace, district and markaz, her degree (Mansoura
University, Pharmacy, 2024) and her labour registration certificate number, issuer and date.

- **Run:** `owner-ops.ts hiring-facts --employee <HR id> --body <file.json>` (dry run first, then `--apply`).
- **Body:** three optional sections, each holding only the fields it lists:
  - `facts`: the hiring pack's facts (the Arabic name, National ID, social insurance number and the like).
  - `profile`: the hiring profile (nationality, birthplace, the address parts, occupation code).
  - `master`: Employee Master fields read off the papers (birthplace, education, the Kaab Elamaal number, issuer
    and date).
  
  Dates are written `YYYY-MM-DD`. An unknown key is refused. So is any pay, hire-date or contract-term key.
- **Function:** `saveHiringPackEmployeeFacts` and `saveHiringPackProfile` (`src/lib/hiring-pack/service.ts`). When
  `master` is present, the save goes through `upsertEmployee` with `hiringFactsEmployeeMutation`. A profile save
  starts from the STORED profile row, never from the values the pack fills in by itself.
- 🔴 **Leave the street and building blank unless the owner gives them.** A typed street re-geocodes the home pin
  through `syncResidenceFromHiringAddress`, and outstation distance is measured from that pin.
- **Proof:** the run re-reads the employee row, the hiring profile and the pack's list of what is still missing.
  Pay, posting and probation end are unchanged.

## Recruitment

### Fill a candidate's empty fields from the CV already read ("gap-fill them")

Use this when intake's own fill was lost, as with a `cv_auto_apply_failed` row in `app_error_events`.
It fills the card from the candidate's latest SAVED extraction and pays for no new CV read.

- **Chain (intake's own, in order):**
  1. `getLatestCvExtraction(candidateId)` (`src/lib/recruitment/cv-extraction.ts`). Check that its
     `extractionId` is the one you inspected.
  2. `getCandidate(candidateId)`.
  3. `selectAutoApplyFields({ candidate, candidateWasCreatedByThisIntake, extractedFields: extraction.fields, positionKey: extraction.positionKey })`
     (`cv-auto-apply.ts`). `candidateWasCreatedByThisIntake` is true only when the candidate's
     `ats_cv_intake_events` say `candidate_created` and never `candidate_matched`. It is the gate that
     lets the email and phone fill.
  4. `updateCandidate(candidateId, payload)`. If the write is refused, retry once without
     `email`/`phone`, the way `cv-intake-service.ts` does.
- **Only blank columns are filled.** A human edit always wins.
- **A value the owner holds back is DELETED from the payload, never sent as null.**
- **Never write:**
  - `applied_fields`, which means "a human reviewed it";
  - raw SQL on `email`, `phone` or `national_id`, because `updateCandidate` keeps `email_norm` and
    `phone_norm` right.
- **The whole pool at once:** `scripts/recruitment-apply-reread-fields.ts`, dry run with `--dry-run`.
  It runs the same chain over every candidate's latest extraction and skips rejected candidates.
- **Proof:** read the candidate row back, comparing the columns before and after, `email_norm`,
  `position_specific_fields` block counts, and a status unchanged. Also check that the extraction's
  `applied_fields` is still null.
- **First run:** 4 Dec 2026, two candidates, after PR 908. One NUL character
  in their CV reads had made intake's fill fail. The owner held back Hatem's misread graduation year
  (2026, born 1987) and chose to fill the second one's card although he was rejected.

### Clear Needs placing from the applicants' own answers ("automate placing them")

Files every live CV in Needs placing whose OWN answers make a whole placement: their role tap, region
and area, on the record or in their WhatsApp conversation. It never reads the CV and never guesses.

- **Run (from a tree on `origin/main`):**
  `node scripts/run-ts.mjs --env scripts/recruitment/place-existing-candidates.ts --needs-placing-only`
  is the dry run. It writes `xlsx/place-existing-candidates-dry-run-<date>.xlsx`, one row per Needs
  placing CV with its reason. Apply with `--needs-placing-only --apply --confirm-production=<planSize>`.
- **It leaves these in Needs placing, with the reason in the workbook:** a Medical Rep with no area,
  an area the company list does not know ("kom hamada", "Helwan"), a District Manager with no region,
  the retired Human Resources tap, no reply at all, and a WhatsApp number shared with another record.
  HR's own filing is kept as it is.
- **Proof:** `public.ats_workspace_counts(...)` → `by_tab.needs_placing`, the number the screen shows.
- **First run:** 19 Dec 2026. Needs placing went from 166 to 94. The run filed 72 CVs: 66 Office
  Coordinator applicants of 3–5 Sep whose tap had never been filed, 3 Medical Reps, 1 Area/Regional
  Manager, 1 District Manager and 1 HR Section Head.

### Merge an applicant's duplicate records ("merge the duplicates")

One person, two records: the same WhatsApp number and the same name, or the same email and phone in
both CVs. Find them in Needs placing by a `phone_norm` that another live record shares.

- **Which record stays (owner, 19 Dec 2026, "Merge, keep rejection"):** the one that carries a decision
  (a rejection or shortlisting by HR) or a tab filing. The other folds into it. Never the other way
  round, because the merge never borrows a status.
- **Run:** a one-off script under `node --env-file-if-exists=.env.local --experimental-transform-types
  --experimental-specifier-resolution=node --no-warnings --import ./tests/register-alias-loader.mjs`
  that builds B-10's access (his one `app_auth_users` row, `createAccessContext`) and calls
  `mergeCandidates(access, { survivorId, duplicateId })` (`src/lib/recruitment/candidate-merge-service.ts`),
  the function behind the merge button. Print `result.summary`.
- **It carries across:** files, CV readings, intake records, interviews, manager sends and filings,
  view markers, folder filings, history, comments, the WhatsApp session and (since 19 Dec 2026) the
  tab filing. In a tab both records hold, the kept filing takes the region and area it was missing.
  Since 20 Dec 2026 also: area-manager notices, logged calls, interview-request lines, template sends,
  WhatsApp chats and the attachments saved from them; since 24 Dec 2026 the bot's question about an
  email address that cannot receive mail. Medical Rep interview results and
  recommendations are append-only (the database refuses an UPDATE), so they are COPIED onto the kept
  record, every column kept, and each notice is pointed at its result's copy; the originals go with
  the duplicate.
- **It does not carry:** call actions and the two CV-embedding tables, deleted with the duplicate on
  purpose (derived rows, rebuilt from the kept record's newest CV reading). `leftToTheForeignKey`
  lists them.
- **Proof:** the duplicate's id no longer exists, the kept record holds both files, and
  `ats_workspace_counts(...)` → `by_tab.needs_placing`.
- **First run:** 19 Dec 2026, one candidate, then six more pairs. Needs placing went from 64 to 54.

### Facebook hiring forms — connect the Page ("connect the Facebook forms", "the Facebook token is in Railway")

- **What it is (22 Dec 2026):** somebody who fills in the form on a Facebook or Instagram hiring advert becomes a
  candidate, with their answers, and Talent Acquisition gets the usual new-applicant notice. Meta calls
  `/api/webhooks/facebook` at once; every ten minutes `runFacebookLeadCheck`
  (`src/lib/recruitment/inbound/facebook-lead-catch-up.ts`) asks Meta for anything missed. The state is the "Facebook
  hiring forms" panel on Inbound CV Intake Health. Phoenix sends nothing to the applicant and changes no advert. It also
  makes the forms themselves (below).
- **His hand, and only his:** a Meta app and a system user in the business that OWNS the hiring Page (a system user
  can use only an app of its own business), with the Page assigned to the system user including its adverts and leads,
  and the token generated with all six of `leads_retrieval`, `pages_manage_metadata`, `pages_show_list`,
  `pages_read_engagement`, `ads_management` and `pages_manage_ads` (without the last, Meta neither lists nor makes a form). If the business limits who may read leads (Business settings → Integrations → Leads access),
  the system user and the app are added there. A session never generates, reads or pastes the token or the app secret.
- **Storing them:** he runs `& ~/.claude/scripts/facebook-hiring-keys.ps1`, then presses Copy in Meta on the token and on the
  app secret. Each is checked with Meta and saved as he copies it, never printed. The session sets `FACEBOOK_LEADS_PAGE_ID` and a random
  `FACEBOOK_LEADS_VERIFY_TOKEN` on the app, and all four on the worker as references to the app's.
- **Nothing is clicked for the webhook:** once the four keys are live the next check sets the address and switches on
  the Page's `leadgen` notice itself. If the Meta app already sends its Page events elsewhere it changes nothing,
  and the panel says so; applicants still arrive, up to ten minutes later.
- **Proof:** the token is in use only once `/api/healthz` `startedAt` is later than the save. Then
  `select value from ats_recruitment_settings where key = 'facebook_leads_status'`: `error` null, `instant` true, and
  the hiring forms listed by name. A form listed under `otherForms` is not read: its name or a question must mention
  the job. When people answer a form that mentions neither a job nor a sale, the desk gets one notice asking which it
  is. If it IS for hiring, teach `isHiringForm` its wording, ship that, then queue its leads again from Meta (kept
  90 days): the first pass closed them as "ignored", so their queue rows go back to `queued` by hand. Meta's own test lead (Lead Ads Testing Tool) proves the road and is never made a candidate.
- **A Medical Rep** from Facebook waits as held in Medical Rep Hiring until their CV reaches a company WhatsApp line
  (his rule of 7 Nov 2026); every other role is ready at once.
- **Their CV on WhatsApp joins the same record** (owner, 23 Dec 2026) when it comes from their own chat, on the number
  the form gave, with their name on the CV, onto an open record that has no CV yet (`facebook-cv-join.ts`). A CV that prints
  another person's number or email stays apart. Anything less, or WhatsApp first and the form afterwards, makes two records that the duplicate check pairs.
- **Phoenix makes the forms** (owner, 23 Dec 2026: "AUTOMATE THAT"): one for each different job title among the open
  vacancies (`req_open`, `req_published`; on hold is left out), named `Hiring - <job title>`, inside the same ten-minute
  check, after the leads were read (`facebook-form-maker.ts`; the words are `facebook-form-draft.ts`). A form shows nowhere
  until a hiring advert is pointed at it.
  - **First, once, by somebody who manages the Page:** accept Meta's lead form terms at
    `https://www.facebook.com/ads/leadgen/tos/?page_id=<Page>`. Meta takes no form before that. The panel shows the link while
    it is waiting, and the forms follow within ten minutes.
  - **It asks:** full name, phone, email, city; "Which governorate do you want to work in?" (27) and "Years of experience",
    each only for the jobs the WhatsApp screening questions ask it of (Recruitment → Screening questions). 🔴 Never a salary
    question: Meta wants its permission before a form asks about income, and one refused question stops the advert.
  - **The last screen's button** opens WhatsApp on `NEW_CHANNEL_APPLY_WHATSAPP_NUMBER` (01159888247), the line every job post
    uses, with "Hello, I applied on Facebook for <job>. This is my CV." ready to send. Never
    `RECRUITMENT_APPLY_WHATSAPP_NUMBER`: that is the 010 line recruitment left on 6 Dec 2026.
  - **Once for ever:** Meta lets nobody change or delete a form. What was made is in `ats_recruitment_settings`,
    `facebook_hiring_forms`: a title in it is never made again, not even when its form is archived on Meta, and a form
    somebody built under the same name counts. To have one made again after a change of words, archive it on Meta, take
    its title out of that record, and give the new form another name in `hiringFormName`.
  - **A form Meta refuses** holds up no other; the panel says why, and it is tried again an hour later.
  - **A form somebody builds by hand** works too when its name or a question mentions the job.

## Medical insurance

### Fill the Employee Master from the medical insurance register ("sync insurance to the master")

First run 27 Nov 2026, on the owner's "synchronize from medical insurance module to employee master
the needed data". It filled 4 records: three Libano-Suisse card numbers and one mobile number. The
same day, on "cost in module in cost and invoices", it also wrote the monthly cost into 10 records.

- **Run:** `owner-ops.ts sync-insurance-master` (no flags: it reads the whole register).
- **Function:** `syncEmployeeMasterFromMedicalInsurance` (`src/lib/medical-insurance/service.ts`). The
  rule is `planEmployeeMasterSync` (`master-sync.ts`). The cost rule is `planMedicalInsuranceAmounts`. It asserts
  `medical_insurance` read, `medical_insurance_invoices` read and `employees` update.
- **What it writes:** "Medical Insurance Card Number" from the person's own employee row on the register.
  A blank number is filled. One that differs (the cancelled MetLife policy's 2 to 4 digits) is replaced.
  National ID, birth date, gender (M/F → male/female) and mobile (the insurer's 10 digits → 01…) are
  written ONLY where the master is blank. "Medical Insurance" takes the module's monthly cost — what the
  employee pays for the payroll month on the Cost and Invoices tabs (`getPayrollMedicalInsuranceCharges`),
  December 2026 or the current month after it. An active employee the module charges nothing holds 0; a
  leaver keeps the figure history holds; a row the module cannot price is printed, never guessed. Payroll
  reads the module itself from December 2026, so this figure cannot charge twice. Each update is guarded on the value it read. It is audited and
  names B-10 to `employee_change_log` through the actor headers, so it is not unattributed.
- **What it never writes:** "Card Received (Yes-No)" and its date (the register cannot know the employee
  holds the card). A value present on both sides that differs is printed under "Differ on
  both sides" for a person to settle.
- **Proof:** the run reads the changed `employees` rows back. `employee_change_log` names `actor_login_id`
  B-10 for each one.

### End a leaver's cover ("end the resigned employees' insurance")

First run 27 Nov 2026, on the owner's "End the three resigned employees' insurance cover". It ended three
employees the Add/Remove screen listed to remove; none had family on the policy.

- **Run:** `owner-ops.ts end-insurance-cover --employee <HR id[,HR id…]>` (up to 20; dry run first, then
  `--apply`).
- **Function:** `updateMedicalInsuranceMember(owner, memberId, { action: "end", coverageEnd, endReason })`
  (`src/lib/medical-insurance/service.ts`), the same call the Add/Remove screen's "End cover" makes. It
  asserts `medical_insurance` update.
- **What it writes:** the end day and reason come from the screen's own removal row
  (`getMedicalInsuranceView().actions`, kind `remove`): `effectiveOn` and `reason`, never a typed date. Someone
  who left before their cover started is ended on its first day ("voided from its first day"). Their spouse
  and children end with them. An HR id the screen does not list to remove is refused, and nothing is ended.
- **What it never does:** delete a row, send the insurer anything, or touch a bill. The member file still goes
  to Libano-Suisse by a person's hand.
- **Proof:** the run reads back each person's register row and their family's rows (`coverage_ends_on`,
  `end_reason`); the audit log (`writeRequiredAuditLog`) holds one row per end, by B-10.
- 🔴 **Send the deletion to Libano-Suisse FIRST, then end the cover.** The To remove list shows only people whose
  cover is still open in Phoenix, so ending it takes them off the list and out of the Send. On 27 Nov 2026 the
  three were ended at 11:10 before any real deletion went, and B-76 was then missing from To remove.

### Take someone who still works here off the insurance ("she didn't resign, remove her")

First asked 29 Dec 2026. Medical insurance, Members, **Exclude** on the person: their cover stays open and they appear on
Add or remove under **To remove**, where the owner ticks them and presses Send. The Send ends the cover. From the code it is
`addMedicalInsuranceException(owner, { decision: "keep_out", hrId, reason })`. Someone already ended by hand is put back
first with `reinstate-insurance-cover` (it revokes a live Exclude, so exclude after it, never before).

### Put an ended cover back ("bring them back on To remove")

First run 27 Nov 2026, on the owner's answer "Only bring back these three" (B-76, OF-0005, PD-0042), so their deletion could be sent from the Add/Remove screen.

- **Run:** `owner-ops.ts reinstate-insurance-cover --employee <HR id[,HR id…]>` (dry run first, then `--apply`).
- **Function:** `updateMedicalInsuranceMember(owner, memberId, { action: "reinstate" })`, the register's own
  "Put back": the row reopens, a live Exclude is revoked, and the family that end took with them comes back.
- **What it refuses:** an HR id with no ended employee row on the policy in force, or with more than one; every
  name is settled before anything is written.
- **After the Send:** end them again with `end-insurance-cover`; the screen gives the same day and reason.

## Rep tablets

### Make a tablet that already carries Phoenix Position actually start it

- 🔴 **AN APK HEADWIND HAS INSTALLED IS NOT AN APP THAT HAS RUN, AND THIS IS THE APP WHERE THAT IS THE
  WHOLE DIFFERENCE.** Measured on production 26 Nov 2026: Phoenix Position 1.0.0 was installed on
  PHX-TAB-0007 and PHX-TAB-0008, both of which had checked in that morning, and
  `device_position_agents` held **zero rows**. The app shows the rep nothing — no icon, no
  notification, no screen — so nobody can open it, and Android keeps an app that has never run in the
  **stopped** state, where not even `BOOT_COMPLETED` reaches it. Until something starts it once it
  mints no install id, says no hello and schedules no rounds.
- **The cause was one false field, and it is now true.** The application row's own `runAfterInstall`
  (application 98) was `false`, so Headwind installed the APK and ran nothing.
  `setHeadwindAppRunAfterInstall({ applicationId, runAfterInstall: true }, "B-10")` turns it on — it
  reads the whole app row and sends it back with that one field changed. 🔴 **It governs the NEXT
  install only**: Headwind acts on it at install time, so it does nothing for a tablet already holding
  the app.
- **For a tablet already holding it:** `owner-ops.ts start-tablet-agent --tablet PHX-TAB-0007` —
  `startPositionAgentOnTablet` in `src/lib/devices/positions/start.ts`, Headwind's own `runApp` push,
  which the launcher turns into a `startActivity` on that package. An explicit start by another app is
  what lifts the stopped state. Run it with `railway run` (the credentials are production-only, as
  below), and it is audited as `tablet_position_agent`.
- **It refuses a tablet that has not got the app**, and says "could not be read" rather than "has not
  got it" for a tablet whose app list is empty — the push answers 200 whatever package it names, so
  without that read a tablet the app never reached would look exactly like one that just started it.
- 🔴 **START THEM ONE AT A TIME.** Two identical Lenovos give identical introductions, so the only
  certain way to know whose install is whose is to push to one tablet, wait for exactly one new row,
  bind it, then push to the next. A wrong bind puts one rep's movements on another's tablet.
- **Proof:** `owner-ops.ts tablet-agents`, or
  `select install_id, device_number, first_seen_at from device_position_agents order by first_seen_at desc`.
  The hello arrives as soon as the tablet receives the push; a tablet that is off the network gets it
  at its next check-in.

### Say which tablet a Phoenix Position install is (and read its trail)

- **Why it needs doing at all.** The rep tablets' own Phoenix Position app enrols ITSELF: it says hello
  with an install id it minted, Phoenix answers a token once, and from then on it posts its fixes with
  that token. Nothing in that exchange says which tablet it is — the app is deliberately silent on the
  tablet (`rep-tablet-never-shows-tracking-golden-rule`), so nobody types a number into it. The install
  arrives UNBOUND, its fixes are kept with no tablet number, and a person says whose they are.
- **List them:** `owner-ops.ts tablet-agents` — every install that has ever said hello, which tablet each
  is bound to, when it last called, how many fixes it has sent, and whether it is out of service. A read;
  `--apply` means nothing here.
- **Bind one:** `owner-ops.ts bind-tablet-agent --install <install id> --tablet PHX-TAB-0008` — a dry run
  first, then the same line with `--apply`. It calls `bindPositionAgent` in
  `src/lib/devices/positions/agents.ts` and 🔴 **stamps the fixes that install already sent with that
  tablet too** — without it the week before the bind would read as a tablet that reported nothing.
- **Take one out of service:** `owner-ops.ts revoke-tablet-agent --install <id> --reason "<why>"` — the
  install is refused from its next call (403) and the tablet is free to bind a new one. Do this when a
  tablet is factory reset, re-issued or lost: a reset tablet comes back as a NEW install id, and the old
  row would otherwise keep the tablet's number.
- **Which install belongs to which tablet.** The listing prints the manufacturer, model and Android
  version the install reported, and its first hello's time. Match those against the tablet in Headwind
  (its own model and the hour it was set up); where two are alike, bind one and read its trail — a fix
  near the rep's own area settles it. Never guess: a wrong bind puts one rep's movements on another's
  tablet.
- **What it refuses:** an install id no hello has used (404), one already out of service (409), and a
  tablet that is already reporting through a different live install (409, naming it) — one live install
  per tablet, pinned by a partial unique index in the database.
- **Proof:** the run reads that tablet's agent trail back the way the Tablet Dashboard reads it
  (`listAgentFixes`), newest first. Both the bind and the revoke write an audit row under entity type
  `tablet_position_agent`.
- **Permission:** the same `company_devices / approve` check every Headwind route makes.

### Put an app on every rep tablet ("push it to the tablets")

- **Nothing is pushed.** An app reaches a rep tablet because it is listed on that tablet's Headwind set of
  rules; the tablet installs it on its next run. So "push X to the tablets" means: register the APK on the
  tablet server and link it to **all three** rep sets — `Rep tablets` (3), `— Anti Infective` (4),
  `— Pedia` (5). Two lines silently miss an app put on only one.
- **Run it from the code:** `uploadHeadwindApp({ file, rules: "rep", showIcon }, "B-10")` in
  `src/lib/devices/headwind/uploads.ts` — one upload, one link per set, one audit row per set, and it
  moves the registered link onto `https://` itself. `showIcon: false` for an app the rep must not see.
- 🔴 **The Headwind credentials exist ONLY in Railway production** — `HEADWIND_MDM_BASE_URL`, the two
  `_ACCESS_CLIENT_*` values, `_LOGIN` and `_PASSWORD` are in no local env file, so the script is run with
  `railway run --service phoenix-people-workforce -- node --experimental-strip-types
  --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs <script>`.
- 🔴 **THEN CHECK EVERY INSTALL LINK, OR THE APP CAN SIT ON THE RULES AND NEVER ARRIVE** —
  `checkHeadwindInstallLinks("rep")` prints each set's broken count. One dead link stops that tablet's
  whole update run at that app, so a link nobody checked keeps the new app off the fleet. Measured
  26 Nov 2026: Phoenix Position was correctly on all three sets (one link each, 200) while **Telegram's
  own `https://telegram.org/dl/android/apk` had rotted into a 302** — one broken of 12, 13 and 13.
- **A publisher's URL rots into a redirect, and the cure is the file the server already holds.** Probe
  `https://mdm.satopharma.com/files/<name>` with a HEAD first: the big third-party apps are already on the
  46 GB volume at `/usr/local/tomcat/work/files` (Telegram, WhatsApp, WPS). Then edit that app's version
  row **in place** — `PUT /rest/private/applications/versions` with its `id` kept, never a configuration
  PUT (§8.14) — so the download becomes that address, which answers 200 by itself.
- 🔴 **THE ROW'S `version` AND `versionCode` MUST MATCH THE FILE ON THE DISK, or every tablet
  re-downloads it hourly for ever** — the launcher compares an app row by `versionCode`. **Do not type
  the pair in by hand any more:** `owner-ops.ts match-app-version --app <app number>` reads the real
  `versionCode`/`versionName` out of the APK's own binary manifest and puts the row back level with it.
  It reads the file by **ranged requests off the server** — about 100 KB over four reads of an 81 MB
  APK — refuses when the file turns out to be a different package (that would hand the fleet another
  app under this app's name), keeps the row's own `id` so no second row appears beside it, and reads the
  row back afterwards, because this endpoint has answered OK while storing nothing before. Dry run
  first, then `--apply`. A typed number is what put the fleet in the loop twice: 26 Nov 2026 the row
  claimed 13.1.0 / 72299 while the file under it had become **13.3.1 / 73469**.
- 🔴 **A BIG APK CANNOT BE UPLOADED FROM THE LAPTOP — CLOUDFLARE CUTS IT AT HTTP 524.** `mdm-console` sits
  behind Cloudflare Access, whose origin wait is about 100 seconds, and 81,653,599 bytes of Telegram 13.3.1
  died there (`uploadBytes`, 26 Nov 2026) having registered nothing. A file that big reaches the disk only
  from the server's own side: `phoenix-entrypoint.sh` fetches the three everyday apps at every start and,
  since 26 Nov 2026, re-fetches a floating source whose publisher is serving a different `content-length`.
- 🔴 **A REFRESHED FILE ON THE DISK STILL REACHES NO TABLET THAT HOLDS THE OLD BUILD — THE VERSION ROW IS
  THE TRIGGER.** The launcher compares what is installed against the row's `versionCode`, so bumping the
  row to the file's real pair is the hand step that actually ships an update to the fleet.
- **Proof:** read the sets back (`readHeadwindConfigurationApplications`) — one link per set, `action 1`,
  `remove false`, the version you sent — and then the link report showing **0 broken on all three**
  (measured 26 Nov 2026: 0 of 12, 0 of 13, 0 of 13).

### A tablet that stopped updating an app ("PHX-TAB-0007 is still on the old Telegram")

31 Dec 2026. The hourly tablet watch now names one by itself: *"Telegram still on 13.2.1, its rules want 13.5.0"*.

- **The cause, almost always.** One install failed. The launcher remembers that by the file's path and never tries that app
  again in the background, whatever the version row says. The tablet's own log says
  `Skip download due to previous install failure: <package>` at every check-in (`plugin_devicelog_log` in the tablet
  server's database, read through `railway ssh -s phoenix-headwind`).
- **The cure needs no restart and shows the rep nothing.** Send that one tablet the push message `clearDownloadHistory`,
  then ask it to check in. There is no button and no `owner-ops` job. From an up-to-date tree, a small script run with
  `railway run -s phoenix-people-workforce -e production -- node scripts/run-ts.mjs <file.ts>`:
  1. `resolveHeadwindActionTarget("<tablet number>")`;
  2. `callHeadwind("/rest/private/push", …)` with `broadcast: false`, `deviceNumbers: [target.deviceNumber]`,
     `messageType: "clearDownloadHistory"`, `payload: ""`;
  3. `writeRequiredAuditLog` with `entityType: "headwind_device_command"`, as `commands.ts` writes it;
  4. `issueHeadwindCommand({ deviceNumber, command: "APPLY_SETTINGS" }, <his login>)`.
- **Clear it once more after the install.** Two update runs at once fetch the same file: the first logs
  `installed successfully` and deletes it, the second logs `Failed to install … ENOENT` and leaves the mark that blocks the
  NEXT update. That late failure is not a failed update.
- **Proof:** the version in the tablet's own app list at its next check-in, never the row and never the push's answer.

### Stop a rep turning the tablet's protections off ("protect the tablet")

Owner, 26 Nov 2026: *"want to make sure he can't turn the location off. He can't turn the mobile network
or the Wi-Fi off. He can't reset the tablet. He can't be developer mode. He can't install apps … but
without irritating the usage."*

- **Run:** `owner-ops.ts lock-rep-tablets` (dry run), then `--apply`. One job, all three rep sets of
  rules; it prints every lock with **what it costs a rep** before it sends anything, and it only ever
  ADDS — nothing is taken off, so a routine save can never quietly unlock a tablet.
- 🔴 **THE VOCABULARY IS ANDROID'S, NOT HEADWIND'S.** The launcher splits a configuration's
  `restrictions` string on commas and calls `DevicePolicyManager.addUserRestriction` for each piece
  (`Utils.lockUserRestrictions`), so a token Android does not know is **silently ignored**: the lock
  reads as applied on the server and holds nothing on the tablet. `src/lib/devices/headwind/restrictions.ts`
  carries the vetted list with each token's Android version, and refuses anything else by name.
- **Already carried before this:** `no_factory_reset`, `no_safe_boot`, `no_debugging_features`,
  `no_add_user`, `no_config_location`, `no_uninstall_apps` — so factory reset, developer mode and the
  location switch were his three that were already answered.
- **Added 26 Nov 2026:** `no_change_wifi_state` (Wi-Fi cannot be switched off; joining and switching
  networks still works), `no_airplane_mode` (the one tap that kills Wi-Fi and data together),
  `no_config_mobile_networks`, `no_network_reset`, `no_install_unknown_sources` (nothing side-loads; the
  agent still installs everything Phoenix sends, as the device owner) and `no_control_apps` (Settings >
  Apps can no longer force-stop an app or clear its data — this is what stops the position agent being
  stopped by hand).
- 🔴 **THE TWO THAT MUST NEVER GO ON, BOTH OF WHICH READ LIKE EXACTLY WHAT WAS ASKED FOR.**
  `no_install_apps` — AOSP: *"This user restriction also prevents device owners and profile owners
  installing apps"* — would stop every app, launcher and Phoenix update ever reaching the fleet again;
  `no_install_unknown_sources` is the one that was wanted. `no_config_wifi` stops the rep joining or
  switching a network at all, not just turning Wi-Fi off; `no_change_wifi_state` is the one that was
  wanted. Both are refused by name with the reason.
- 🔴 **AND THE ONE THING NO ANDROID LOCK CAN DO: the mobile-data switch.** There is no `DISALLOW_*` for
  it — `no_config_mobile_networks` covers only the network's settings — so a rep can still turn mobile
  data off in quick settings. Only a launcher that turns it back on closes that, and that is a launcher
  build (`Omar-3-xx/hmdm-android`, `patch-launcher.yml`), not a rules change. Say this plainly rather
  than reporting "he cannot turn the network off".
- 🔴 **The launcher never lifts the four protective blocks** (factory reset, safe boot, debugging, add
  user) even if they are taken off the rules, so leave them in — see `.claude/rules/devices.md`.
- **Proof:** every rep set of rules read back off the server with all twelve locks on it. Each tablet
  picks them up at its next check-in; Android enforces them, not a screen.

## Phoenix CRM

### Merge the customers the duplicates page lists ("One doctor, two rows")

- **Where the list comes from:** `/admin/phoenix-crm/duplicates`. A pair marked "Not merged" because the owner
  split it is two people and stays apart, always.
- **Read first, before offering anything:** visits, plan lines, places, linked pharmacies and moves on both rows.
  The page does not say when the merge will be refused. Two visits on one day (`visit_same_day`) or two plan
  lines on one day (`plan_same_day`) refuse it, and only the owner says which visit goes.
- **A pair the page marks "At the same door"** (since 25 Dec 2026) is a short name beside a full one, found by where
  the two clinics stand. Read the sign in both place photographs first; then keep the row with the full name, or
  rename the kept row through `phoenix_crm_rename_customer` (send the speciality too, or it is blanked).
- **What runs, in one transaction through `scripts/apply-sql-file.mjs`:** a dated backup schema
  (`phoenix_crm_merge_backup_<date>`) first; then, only on his word, `phoenix_crm_admin_delete` with kind
  `visit` for the repeated visit (it keeps a copy in `phoenix_crm_admin_deletions`) and the repeated plan lines
  by id; then `phoenix_crm_merge_duplicate_customer` with him as the actor.
- **Dry run:** the same block ending in `raise exception`, which prints the counts and rolls everything back.
- 🔴 **The merge does not move linked pharmacies** (`phoenix_crm_customer_pharmacy_links`, five at most). Move the
  ones the kept row lacks in the same block. Grade and potential stay the kept row's.
- **Proof:** the spare row is `dropped` / `duplicate` with no visits, and the page's own loader no longer lists the pair.
- **Done this way first, 25 Dec 2026:** five pairs on three reps' lists, two of them with a repeated visit removed; then
  24 same-door pairs in one block that afternoon.

### Put doctors on a rep's list for her to validate (and their hours)

- **Run:** `owner-ops.ts load-crm-list --seat <territory seat id> --body <file.json>`
- **What it calls:** the SFE's own list-template path. `buildListTemplateFor` builds the territory's
  template (the download, seat marker included), the runner writes the body's rows into it, and
  `importListTemplate` uploads it. That is the function behind `POST /api/phoenix-crm/list/template/import`.
  The route's gate (`assertPermission(…, "phoenix_crm", "approve")`) and its audit line run as well.
  Every check of the upload applies: the seat marker, the row rules, and the database's skip for a name
  already on the list.
- **Body file:** rows in the template's own column keys.

  ```json
  {
    "customers": [
      { "listType": "PM", "name": "<doctor, Arabic as he is known>", "speciality": "Chest",
        "daysAndHours": "Tue 6:00 PM - 7:00 PM", "whereToFind": "<hospital — town, clinic, day>",
        "note": "<a line for the rep>" }
    ],
    "hours": [
      { "listType": "PM", "name": "<a customer already waiting to be validated>", "daysAndHours": "Tue 7:30 PM - 8:30 PM" }
    ]
  }
  ```

- **What lands:** each `customers` row is a `pending` customer (origin `new`) under the rep's
  **To validate**. That is how she is asked: no notice goes to a rep from here, and Phoenix CRM sends
  no email. She validates him at the door, seating him in the building within 300 m. The place is
  never a column. `hours` sets the days and hours on a customer still pending and placeless, and
  nothing else about him.
- **The seat:** the rep's territory seat (`SEAT-…`), read from `au_v_org_tree` by her name. It is never her HR id.
- **AM or PM at a hospital follows the seating** (the place's `session`), never the list. No app door
  moves an existing customer between AM and PM.
- **Proof:** the runner reads the territory's rows for every name in the body (status, origin, hours, where to find them).
- 🔴 **Until 26 Nov 2026 the first sheet's hours never landed**: the payload sent `intake_timings`
  and the loader reads `timings`. That affected 1,667 customers, 6 Oct to 26 Nov. After the fix a new
  customer's hours land with him. For the 26 Nov rows they were set afterwards through `hours`.
- First done for PD-0030 (Pedia, Menoufia 1, `SEAT-PED-REP-D12`), 26 Nov 2026. The owner sent the
  Tuesday timetable of مستشفى الشروق الخاصة. Three doctors were added: محمد محروس (Chest), محمد أنور (ENT)
  and احمد الزهري (Chest). احمد توفيق was already waiting and got his hours.

### Let a rep log one place as AM and as PM ("make it AM or PM")

- **Run:** the same `load-crm-list` job, with **two `customers` rows of the same name, one `"listType": "AM"`
  and one `"listType": "PM"`**. Dry run first, then `--apply`.
- **Why two rows:** a customer holds exactly one list (`phoenix_crm_customers_list_type`: AM, PM or
  Pharmacy), and no app door moves one between AM and PM. The loader's `already_on_the_list` skip
  compares the folded name **within the same list type only**, so the AM and the PM row are both
  accepted. A building seating cannot do it either: `phoenix_crm_insert_place` refuses a second seating
  of one customer in one building (`already_seated`), so one customer gets one session there.
- **What lands:** two `pending` customers under the rep's **To validate**. He validates each one at
  the door, and then plans and logs the morning visit on the AM row and the evening visit on the PM
  row. The AM and PM figures stay apart, as the golden rule requires.
- **Proof:** the runner's own read, then `phoenix_crm_customers` by seat and name: two rows, `AM` and
  `PM`, `pending`, `origin = new`.
- First done for AI-0033 (Anti-Infective, Giza 5, `SEAT-AIF-REP-GZ5`), 26 Nov 2026:
  مسجد الميدان الخيرى, AM `a8ff2daa-af40-4ed9-aea2-291e419d3e27` and PM `a518a129-1981-41e8-aa1c-0516e4ccf4a6`.

### Change how many PM and AM a plan day holds ("make weekly plans only accept up to 3 am accounts and 12 pm")

- **Run:** a migration that sets the one settings row and the two column defaults together, as
  `supabase/migrations/20261208224221_phoenix_crm_plan_day_caps_12_pm_3_am.sql` does: `update
  public.phoenix_crm_settings set pm_daily_cap = …, am_daily_cap = … where id = 1`. Move
  `PHOENIX_CRM_DEFAULT_SETTINGS` (`src/lib/phoenix-crm/types.ts`) and the two numbers
  `tests/phoenix-crm-rules.test.ts` pins in the same PR. The Super Admin's Settings tab changes the
  row alone, with no merge.
- **Why it is only numbers:** the limit is per DAY, PM and AM apart, and every reader takes it live
  (the save, the send, Suggest, the copies, the capacity board). No code path changes.
- **What it leaves alone:** weeks already sent or approved keep what they hold; only a day a rep
  saves or a week he sends afterwards is held to the new numbers. Say how many stored days are over
  the new numbers before applying (count `phoenix_crm_plan_items` by plan, day and list type).
- **Proof:** `select pm_daily_cap, am_daily_cap, updated_at from phoenix_crm_settings where id = 1`,
  and the two `column_default` values from `information_schema.columns`.
- First done 8 Dec 2026: 15 and 5 became 12 and 3. Account: `docs/phoenix-crm-plan-cap-on-send.md`,
  "12 PM and 3 AM".

### Validate waiting doctors from a building's timetable

- **On screen since 27 Dec 2026:** Place checks, tab "Named on a timetable": it finds them by itself, reads the hours, and
  his Validate does the steps below. The runner is for a doctor that tab does not list.
- **Run:** `owner-ops.ts seat-in-building --seat <territory seat id> --building <shared place id> --customers <id,id,…> --reason "<why, 10 to 500 characters>"`
- **What it calls:** `seatWaitingCustomersInVenue` in `src/lib/phoenix-crm/server/place-move.ts` (Super Admin only), which
  calls `phoenix_crm_seat_waiting_customers_in_venue`. It seats each customer at the building's own point, with the
  building's timetable as his photograph, exactly as the move into a building does. It never validates anybody.
  `settleVenueTimetable` then reads the board for each of them, and the database validates only a customer the board
  names (`match`) with no review waiting. A board that does not name him leaves him waiting.
- **What it refuses:** a building that is retired, still waiting for the Super Admin, or has no timetable on file; a
  customer who is not on the seat, is a pharmacy, is not waiting, already has a place (the move is his door), or has
  no hours yet (set them first with `load-crm-list`'s `hours`). The runner reads all of this first and fails with
  the same refusals before anything is written.
- **The ids:** the building from `phoenix_crm_shared_places` by seat and name; the customers from
  `phoenix_crm_customers` by seat and name, `status = 'pending'`.
- **Proof:** each customer's status, `validated_at`, his new place and the board's verdict for him.
- First done for PD-0030 (`SEAT-PED-REP-D12`), 26 Nov 2026: the four doctors on the Tuesday timetable of مستشفي الشروق.

### Validate doctors from boards a rep sent with the Phoenix Camera ("validate those … and remove them from camera reviews")

For photos of a building's timetable that carry no location. Camera reviews rightly refuses to approve those: the photo is
nobody's place. The building must already be on the rep's own list and approved. Read its name off the board, never off
the customer's earlier place (St. Mary and St. Mark are two hospitals).

1. `owner-ops.ts load-crm-list --seat <seat> --body <file.json>`: the days and hours the board gives each doctor, as
   `{ "hours": [{ "listType": "PM", "name": "…", "daysAndHours": "Sun 1:00 PM - 3:00 PM; Tue 8:00 PM - 12:00 AM" }] }`.
   A customer whose earlier place was rejected takes them too, since `20261222211439`.
2. `owner-ops.ts add-camera-boards --building <building> --items <item,item>` (`addCameraBoardsToVenue`,
   `src/lib/phoenix-crm/server/camera-boards.ts`): each different board once, the clearer copy of two. Five photos in all.
3. `owner-ops.ts seat-in-building …` (above). A board that is read validates the doctors it names.
4. `owner-ops.ts confirm-seated --building <building> --customers <id,id>` (`confirmSeatedCustomers`): only for the ones the
   board did not validate, and only when his message says to validate them. It is Place checks' Approve on each seat,
   with no comment, so the rep is sent none.
5. `owner-ops.ts close-camera-items --items <item,item> --reason "<why>"` (`decideCameraItem`, rejected): out of Camera
   reviews and into its archive. Only an item still waiting; one that recorded a visit is refused, because there the
   same press deletes the visit.

- **Proof:** the customers `active` with `validated_at`, the items `archived`, and their earlier visits unchanged: a
  seating measures only the visits that were never measured.
- **Read the boards yourself first:** open each photo and check every name and hour. When the AI accounts are out of credit
  the system reads nothing and step 3 validates nobody.
- First done 22 Dec 2026: three doctors at العذراء (St. Mary), `SEAT-CNS-REP-AB1`.

### Enter visits from a rep's paper sheet ("add those visits to his records")

- **Run:** `owner-ops.ts enter-missed-visits --seat <territory seat id> --body <file.json>`
- **What it calls:** `enterMissedVisit` in `src/lib/phoenix-crm/server/missed-records.ts`. That is the Super
  Admin's own "Enter a missed record" panel, behind `POST /api/phoenix-crm/missed-records`, and it calls
  `phoenix_crm_admin_enter_visit`. The route's gate (`assertPermission(…, "phoenix_crm", "update")`) runs first.
  Before any write, the runner reads each day's panel form (`loadMissedRecordForm`). It prints, for every row,
  the list's own name beside the sheet's spelling, and whether a plan was sent that day. It refuses the whole run
  if a customer is not on the territory's list or already has a visit that day.
- **Body file:** one row per visit, single visits only. A sheet never says who went with the rep, so a double or chain visit is refused.

  ```json
  { "visits": [
    { "date": "2026-11-14", "customerId": "<uuid from phoenix_crm_customers>", "planned": true, "sheetName": "<as the sheet wrote it>" },
    { "date": "2026-11-14", "customerId": "<uuid>", "planned": false, "reason": "<10+ characters, read by the manager who decides it>" }
  ] }
  ```

- 🔴 **`planned` is the owner's answer, asked as a multiple-choice question, never guessed.** The parser refuses a row
  without it. An unplanned visit waits in the District Manager's queue, exactly as a rep's own does.
- **Matching the sheet:** read the sheet, then find each name in `phoenix_crm_customers` by seat
  (`status in ('active','pending')`). A customer still pending counts once he is validated. If a name is on another
  rep's list and not on this seat, he is not this rep's customer: put it to the owner, never add him here.
- **What lands:** `capture_source = 'admin'`, `entered_by_hr_id = 'B-10'`, the rep as `rep_hr_id`, no products, no
  location. The panel marks these as entered by the Super Admin. The visit id comes from the seat, the day and the
  customer, so a second run of the same sheet answers "already entered" and writes nothing. Each run writes one audit line.
- First done for PD-0035 (Pedia, Alex East, `SEAT-PED-REP-AB1`), 30 Nov 2026: 24 visits from his sheets for
  14, 15 and 17 Nov, all planned on the owner's word. Four names were not on the territory's list and were left out: three on his word, and a fourth (مستشفي سانت تريز) by the same rule.

### Enter the visits an accepted review request names ("add those visits in her visit record")

- **Nothing is entered without the owner's tick** (5 Dec 2026: "there must be confirmation first"; he chose "You
  tick each one"). Accepting a request enters no visit; he ticks them in the Dispute Center box "Visits named in
  this request". This job is the same two steps from a checkout on `origin/main`. Account: `docs/dispute-center.md`,
  "Visits named in a request".
- **Step 1, list:** `owner-ops.ts enter-request-visits` (every accepted whole-day request), `--request <review
  request id>` (one), or `--employee <HR id>` (one person's). It enters NOTHING. Per request it prints the
  person's words and each customer found with its **key**, on that day's plan or not, not validated yet, and
  whether it can be entered (already visited that day, entered from this request, vacant with no address), then
  a name that fits two people and a name that is nobody on the list. Requests about Training, a Meeting, several
  days or filed before the reason list are counted in one line.
- **Step 2, only what the owner ticked:** `owner-ops.ts enter-request-visits --request <id> --customers
  <key,key,...>` — a dry run — then the same line with `--apply`. `--apply` without `--customers` is refused, and
  `--customers` needs `--request`. Put the keys he names, never every key the list printed.
- **What it calls:** `listAcceptedWholeDayDisputes` (the review desk's own Super Admin read), then
  `previewNamedVisits` (step 1) or `enterTickedNamedVisits` (step 2) in
  `src/lib/private-calendar/named-visit-entry.ts`, the box's own functions. Step 2 re-reads the list and refuses
  a key the request no longer finds, then enters through `enterMissedVisit` (a rep) or `enterManagerMissedVisit`
  (a manager), planned, with no location. The route gate (`assertPermission(…, "phoenix_crm", "update")`) runs
  first.
- **Proof:** after `--apply` it reads the list again: every visit it entered must now read "entered from this
  request". Exit 3 when one does not.
- A name left out is never forced in. If the owner says who it was, enter it with `enter-missed-visits` above.
- What a read-only pass over production found on 5 Dec 2026, before anything was entered: PD-0043,
  1 Dec, 3 names on her list (each carried over and waiting for validation, so they count once validated); AI-0014
  (a manager), 21 Nov, 3 names on her own list. PD-0034's named customers were already visited, and the
  other requests named nobody on the list. Nothing is entered until the owner ticks.

### Enter a district manager's missed day from his email ("do this for <manager>")

- **First:** find the person (`employees.work_email`, then `au_v_org_tree` by `occupant_hr_id`). A `DM` seat
  means a MANAGER's own visits: `phoenix_crm_manager_visits`, never the rep's `phoenix_crm_visits`.
- **What it mirrors:** `enterManagerMissedVisit` and `enterManagerMissedActivity` in
  `src/lib/phoenix-crm/server/manager-missed-records.ts` (the Super Admin's panel on the manager day page).
  Planned or unplanned is READ from his plan, never asked: a customer held by a `single_visit` slot of
  `phoenix_crm_manager_plan_slots` that day gets that `plan_slot_id` and half, anyone else is `is_unplanned`
  (a manager's unplanned visit asks nobody's approval). With no time given the visit is 12:00 Cairo, which is PM.
- **Row shape (copy an existing `client_ref like 'admin:%'` row):** `manager_seat_id` and `line_code` from his
  seat, `area_name` from the customer's seat, `products '{}'`, `client_ref 'admin:'||gen_random_uuid()`,
  `entered_by_hr_id 'B-10'`, no location, `in_vacant_territory false` (a vacant area needs `address`).
- **An office half (a meeting):** `phoenix_crm_save_day_activity(jsonb)` with `seat_id` = his own seat,
  `rep_hr_id` = him, `actor_hr_id 'B-10'`, `half_day true`. A day he recorded himself stays his.
- 🔴 **In a cloud session the production MCP is READ-ONLY** (`25006 cannot execute INSERT in a read-only
  transaction`). The write goes through the Management API, which the proxy authenticates:
  `POST https://api.supabase.com/v1/projects/ozucdzovmcqvepbozvqf/database/query` with `{"query": …}`.
- First done for B-119 (CNS Alex-BHR, `SEAT-CNS-DM-AB`), 6 Dec 2026, entered on 7 Dec: an AM meeting
  with OF-0006, then 7 planned Behira 1 doctors and 1 unplanned (محمد عمرو محمد), exactly as his plan held them.

### How these were run before the runner

On 25 Nov these routes were called on the SPARE laptop's dev server with dev-auth headers
(`x-phoenix-role: Super Admin`, `x-phoenix-hr-id: B-10`, `Origin: http://localhost:3000`) through
`~/.claude/scripts/spare.ps1`. That broke whenever the spare's Wi-Fi dropped, which it did at 22:44
that night. A scratch script that fabricates a Super Admin viewer was refused by Claude Code's safety
check on 9 Oct 2026. `scripts/owner-ops.ts` is the reviewed, committed form: it reads B-10's real
login row instead of fabricating one. A new desk job becomes a new subcommand there, with its recipe here.

## Phoenix CRM

### Approve an off-plan visit in SFE's place ("approve the 4 AI-0016 visits")

- **Run:** `owner-ops.ts approve-offplan-visit --visit <off-plan visit id>`. Dry run first, then the same line with
  `--apply`. One step per run: a visit waiting for the manager goes to SFE on the first run and counts on the second.
- **What it calls:** `decideUnplannedVisit(viewer, { visitId, decision: "approve", expectedVersion })` in
  `src/lib/phoenix-crm/server/unplanned.ts`, behind the route's `phoenix_crm` `approve` gate. It is the same path the
  Team tab's Approve uses (`POST /api/phoenix-crm/visits/unplanned`), pressed as the Administrator with the version
  the visit holds now. The rep is told exactly as he is after the owner's own press.
- **Finding them:** `phoenix_crm_unplanned_visits` where `status` is `manager_pending` or `sfe_pending`, `is_test` is
  false, with the rep's `rep_hr_id` and the `visit_date`.
- First run 21 Dec 2026, after #1399 shipped: AI-0016's four Anti Infective visits (20 and 21 Dec), whose
  manager step the owner had approved. His second press had been swallowed as a repeat until that fix.

### Validate a waiting doctor from another line's place ("Same customer", "approve the 3")

- **Run:** `owner-ops.ts crm-same-customer --waiting <waiting customer id> --source <validated customer id>`.
  Dry run first, then the same line with `--apply`. One pair per run. No note is sent to the rep.
- **What it calls:** `answerLineLookalike(viewer, { answer: "same", waitingCustomerId, sourceCustomerId })` in
  `src/lib/phoenix-crm/server/line-lookalikes.ts`, the "Same customer" button of the "Same customer, other line" card
  (`POST /api/phoenix-crm/validation-reviews/line-lookalikes`). Every guard of the card is asked again on the area as
  it stands, and a pair once answered "Not the same" is refused. The waiting row gets a copy of the source's places
  (`point_source line_twin`, no photo of its own) and is validated in the source validator's name.
- **Finding the pairs:** the rep's waiting rows (`status pending`, no active place) against the other two lines'
  active, validated rows in the same area code with `similarity(name, name)` (pg_trgm) and the same speciality.
  Read `phoenix_crm_line_lookalike_answers` first: a pair he answered `not_same` stays out.
- **Both already validated** ("same doctors", two reps, two places within 150 m): the same command. The runner sees
  both rows validated and sends `mode: "join"` (`joinLineLookalike`): the weaker row's place moves onto the other's
  point, the visits are measured again and the pair is saved as `same`. Copy both rows' `phoenix_crm_places` and
  `phoenix_crm_visits` to a dated backup schema first. First used 22 Dec 2026 for four doctors that CN-0018
  (CNS) and PD-0036 (Pedia) both validated in Cairo East 2.
- First run 5 Dec 2026 23:14 Cairo, on the owner's "Approve the 3": PD-0038 (Pedia, Port Said - Domiat,
  `SEAT-PED-REP-D26`). سلوى أبو الرجا and هشام أبو الهنا from CN-0013's CNS places, سلام السيد رمضان from AI-0031's Anti Infective place.
- **The trap behind the trusted point:** his 44 waiting rows carried only a Phoenix-made `own_contact_crm_id`
  (1000038872 and up) and no `reference_contact_crm_id`, so `previewTrustedPointFor` read 0 old-CRM check-ins for all
  of them. The same doctors had months of check-ins by the previous rep under their own old contact ids (83299 and so
  on), found only by name in `crm_checkins_unified`. A "no readings" answer for a list loaded on 11 Oct 2026 is a
  missing link, not an unvisited doctor. Since 5 Dec 2026 `buildPreview` also reads the old contact of the
  customer's own `imported_history` archived copy on the seat (`archivedCopyContactIds`), and 17 of the 44 were
  validated on the owner's "Validate the 18" with `scripts/phoenix-crm-trusted-point.ts --apply --actor B-10`;
  مستشفى الصفا بدمياط fell short (4 agreeing check-ins on its own contact).

### Validate a doctor for a rep who cannot capture his sign ("validate this dr for <rep>")

- **First read the other two lines.** The owner sends a sign photo and a map pin for a doctor a rep cannot
  validate at the door. Look for the doctor on the same area's other lines (`phoenix_crm_customers` by the area's
  seats and name) and measure each active place against his pin. A validated row there is the route: its photo
  is already on file, so his photo is not uploaded.
- **Run, in order** (dry run first, then `--apply`, each one):
  1. `owner-ops.ts load-crm-list --seat <the rep's seat> --body <file.json>` with one `customers` row (list
     type, the full name as the sign writes it, the speciality the owner gave). The doctor lands `pending`.
  2. `owner-ops.ts crm-same-customer --waiting <the new row's id> --source <the other line's validated row>`.
     The rep's row becomes `active` with a `line_twin` copy of the other line's place.
  3. A visit he asks for: `enter-missed-visits` above. `planned` is still his answer, asked.
- **When no other line has him validated** this route does not exist. "Validate with my photo" needs the rep's
  own live reading or a Phoenix Camera seal (`.claude/rules/phoenix-crm-validation.md`); a photo and a map link
  alone validate nobody, so put that to the owner.
- First done 8 Dec 2026 for B-7 (Anti Infective, Menoufia 2, `SEAT-AIF-REP-D13`): هشام حلمى عبدالغفار,
  General Practitioner, from B-91's Pedia row `682b71cc-c98c-41fa-af30-bb9d9c8444ed`, whose place is 16 m
  from the owner's pin. Then one planned visit for 7 Dec on his answer.

### Give a doctor's second clinic to the other lines ("his second clinic is missing from <rep>'s list")

- Since 24 Dec 2026 Phoenix does it by itself when a clinic is added or approved (`docs/phoenix-crm-line-twins.md`,
  "A clinic added later follows"). Look here only for an older one, or one the rule left out.
- **Find them:** `node scripts/run-ts.mjs --env scripts/phoenix-crm-line-twins.ts` is a dry run; read its "Second
  clinics copied" list. 🔴 Its `--apply` also moves and validates every other pair it lists, so never run it for one
  doctor: announce the whole list and take the owner's word first.
- **Copy one:** `select public.phoenix_crm_copy_line_clinics(...)` with `seat_id`, `customer_id`, `is_test` false,
  `actor_hr_id` and `source_place_ids` (the other line's own place, never a copy). It answers the new place, or why it
  left the clinic out: `source_gone`, `source_in_review`, `no_shared_door`, `has_clinic`, `taken_off`,
  `too_many_places`.
- 🔴 Visits already logged are not measured again.

### Validate a doctor whose clinic has no readable sign ("validate him for <rep>", with her photo of his prescription)

- **First read why she is stuck.** `phoenix_crm_refused_readings` by the rep and day: `signboard_unreadable` or
  `signboard_no_plate` with `signboard_key` = the name she typed and `customer_id` empty means a doctor ADDED AT
  THE DOOR whose save was refused, so he is on no list at all. Her photo stays in storage (`photo_path`, bucket
  `phoenix-crm-photos`); `phoenix_crm_photo_uploads.used_at` is empty for it. The door refuses an unreadable sign
  twice a Cairo day and saves and holds the third for the Super Admin (`.claude/rules/phoenix-crm-validation.md`).
- **Look at the other lines first** (`phoenix_crm_customers` by name across the area's seats): a validated row there
  is the shorter route, "Validate a doctor for a rep who cannot capture his sign" above.
- **Run, in order** (dry run first, then `--apply`, each one):
  1. `owner-ops.ts load-crm-list --seat <her seat> --body <file.json>`: one `customers` row, the full name as his
     paper writes it, his speciality, `whereToFind` = the clinic address on the paper. He lands `pending`.
  2. `owner-ops.ts crm-photo-watch --customer <the new id> --photo <her refused place photo path>`: the Super
     Admin's "Validate with my photo" (`armAdminPhotoValidation`), on HER photo. It refuses a photo the Super Admin
     uploaded or one from another territory. The dry run ends `phoenix_crm_photo_not_issued` by design (its upload
     is fenced). The watch is open 30 minutes and her List shows the doctor with Capture location; she must press it
     standing at the clinic. Nothing is validated yet.
  3. Once `phoenix_crm_admin_photo_validations.status` is `captured`, read the reading against the GPS stamped on
     her photo, then `owner-ops.ts crm-photo-apply --customer <id>` (`applyAdminPhotoValidation`): validated in her
     name, `admin_photo_by_hr_id` B-10. A watch that ran out is opened again by step 2.
- First done 12 Dec 2026 for PD-0026 (Pedia, Behira 1, `SEAT-PED-REP-AB4`): السيد علي سحابه, Internal
  Medicine, Rahmaniya, customer `84ec593c-ecb2-4df9-9079-512806fb0734`, on her 15:00 photo of his prescription.

### Validate a doctor with his own paper, in a building already approved ("validate him for <rep> and put this photo")

- **When:** the clinic is inside a building approved on the rep's list, and the photo is the doctor's prescription. No live
  reading is needed: the building's own point is his place. Compare the paper's address and phone with the building's sign.
- **Run, in order** (dry run, then `--apply`): `load-crm-list` with his `hours` (a rejected place leaves him with none; his
  last retired place holds them); the photo onto the building's timetable through `uploadPhotoBytesForSlot` and
  `appendVenueTimetablePhotos` as `B-10` (one-off script, five photos in all); `seat-in-building`; `confirm-seated`.
- **Safe for the others there:** a customer whose place review is approved keeps his approval when the board is settled.
- **Proof:** the customer `active` with `validated_at`, his place in the building, his review `approved` by `B-10`.
- First done 26 Dec 2026 for AI-0022 (`SEAT-AIF-REP-CA2`), customer `a46c8fef-2fa3-4510-91c6-e8f84adaf381`.

### Approve a doctor's held full name ("approve the full name <name> on <rep>'s list")

- **Run:** `owner-ops.ts approve-crm-full-name --customer <customer id>`. Dry run first, then the same line with
  `--apply`. One customer per run. No note is sent to the rep.
- **What a held name is:** a rep wrote a PM doctor's three names and they matched the board's reading under 60%, so
  the doctor keeps his old name and the new one waits in `phoenix_crm_customers.full_name_held` (with who wrote it
  and when). The job approves it exactly as held.
- **Not this job:** a corrected spelling stays on the "PM full names to check" screen, where the owner types the
  three names himself. A refusal is the next recipe.
- **Finding the customer:** the rep's seat, then `phoenix_crm_customers` by seat and name where `full_name_held`
  is not null. A customer with nothing held is refused before anything is sent, on a dry run too.
- **What it calls:** `decideHeldFullName(viewer, { customerId, decision: "approve" })` in
  `src/lib/phoenix-crm/server/full-name-reviews.ts`, the same path `POST /api/phoenix-crm/full-names` takes.
  Only the Super Admin decides these.
- **Proof:** the customer's `name` is the held one, `full_name_held` is empty, and `phoenix_crm_list_events`
  holds a `customer_renamed` and a `full_name_approved` row by `B-10`. A dropped customer keeps his old name.
- First run 8 Dec 2026 15:40 Cairo, on the owner's word: B-91's (Pedia, Menoufia 2, `SEAT-PED-REP-D13`)
  `682b71cc-c98c-41fa-af30-bb9d9c8444ed` went from هشام حلمى to هشام حلمى عبدالغفار, held since 25 Nov.

### Refuse a doctor's held full name, and clear the whole screen ("clean the screen, approve what is to be approved, reject what is to be rejected")

- **Run:** `owner-ops.ts refuse-crm-full-name --customer <customer id>`. Dry run first, then the same line with
  `--apply`. One customer per run. No note is sent to the rep.
- **What a refusal does:** the doctor keeps the name he has and the held one is dropped. The row keeps
  `full_name_refused_at` and `full_name_refused_name`, and `phoenix_crm_list_events` holds a `full_name_refused`
  row by `B-10`. Nothing under `src/` read those two columns on 8 Dec 2026, so the rep is told nothing. A doctor
  whose kept name is two real names is visited as before.
- **What it calls:** `decideHeldFullName(viewer, { customerId, decision: "reject" })`, the same path as Approve.
- **Clearing the whole screen.** Read every row where `full_name_held` is not null, with `full_name_held_board` and
  the active place's `signboard_check`. The owner left the judging to the session on 8 Dec 2026; it used this:
  - **Approve** when the held name keeps the doctor's first and family name and only adds or changes a middle or
    third name, and the sign does not disagree with those two names. An unreadable sign does not disagree.
  - **Refuse** when the held name carries a word that is not a name (`Surgery`, `Int`, `Uro`), names another
    person, drops or changes a name the sign shows, or changes the family name with nothing on the sign for it.
  - A test account's row is never drawn on the screen and is left alone. A dropped customer's row IS drawn:
    Approve clears it and renames nobody.
- **Traps:**
  - A rep can rewrite a held name between the judging and the run, and Approve takes whatever is held at that
    moment. Read `count(*)` and `max(full_name_held_at)` again just before applying.
  - One customer a run is about 15 seconds. Loop over a file of ids, and retry a run that dies on a network
    timeout: a retry after a write that did land is refused by the job ("nothing held"), so it is safe.
  - The numbers on a list you printed earlier are yours, not the database's. Name the doctor, never the number.
- First run 8 Dec 2026 16:46 to 17:02 Cairo, on the owner's word: 46 approved and 7 refused in about 16 minutes,
  and the screen read 0 after. The 7 refused: three with a speciality word, one that dropped a name the sign
  shows, one naming another person, one changing a name the sign shows, one changing the family name.

### Refuse approved places, remove a saved-twice place, join two copies of a building ("review all <rep>'s validations")

First used 15 Dec 2026, on one Nasr City rep's list. Run as him (`resolvePhoenixCrmViewer` on the `B-10` login), dry run
first behind `scripts/lib/owner-ops-fence.ts`, and save the places, buildings, customers, reviews and visits to a file before.

- **Take back an approved photo:** `refuseValidatedPlace(viewer, { placeId, refusalReason })` (`server/validation-reviews`).
- **Refuse a building:** `decideSharedPlace(viewer, { sharedPlaceId, decision: "reject", refusalReason, note })`
  (`server/shared-places`). The note is read by the rep. A doctor with another active place stays validated; only the rest
  go back to To validate. Earlier visits keep their distance.
- **What a lost validation costs:** the doctor's earlier visits leave every KPI (`customer_validated` is read live from
  `validated_at`) until he is validated again. Count them and say so BEFORE he decides.
- **Remove one of two copies of the same door:** `retirePlace(viewer, { seatId, placeId, reason })` (`server/place-move`).
  🔴 Any other line's copy (`trusted_basis ->> 'source_place_id'`) is retired with it and its doctor goes back to pending.
  `shareAcrossLinesQuietly` brings him back only while the two names still match; a doctor renamed since then is skipped in
  silence. Read the other line's customer afterwards; if he is pending, call `applyLineTwinShares` with that one share,
  its `sourcePlaceIds` naming the place that was kept.
- **Join two copies of one building:** the app has no function. One SQL transaction: lock the seat
  (`pg_advisory_xact_lock(hashtext('phoenix_crm:seat:' || seat))`), repoint each seated place to the kept building
  (`shared_place_id`, `photo_path` = its `schedule_photo_path`, and its point, address, brick, area and region), leave the
  hours, session and review alone, refuse if anybody is still seated in the other one, retire it, and write one
  `place_moved` list event per doctor with `why: shared_places_joined`, before and after. Nobody is notified.

### Rename a doctor on a rep's list ("remove the speciality word from <name>", "fix the name of <doctor>")

- **Run:** `owner-ops.ts rename-crm-customer --customer <customer id> --name "<the whole new name>"`. Dry run
  first, then the same line with `--apply`. One customer per run. No note is sent to the rep.
- **What it calls:** `editCustomerName(viewer, { customerId, name })` in
  `src/lib/phoenix-crm/server/customer-name-edit.ts`, the Super Admin's own name edit on Place checks
  (`POST /api/phoenix-crm/customer-name`). It renames through the list's own `phoenix_crm_rename_customer`.
- **The name's rule:** a PM doctor's name goes through `parseDoctorFullName` (first and last name, the middle
  optional, no title, no place word). An AM account or a pharmacy takes one free name.
- **Refused:** a dropped customer; a customer with a full name still held (decide that first, with the two
  recipes above); a second customer of the same name on the same list. The same-name guard is never switched
  off from the runner.
- **The dry run sends nothing.** It reads the row and checks the name's rule. The same-name guard lives in the
  database and answers only on `--apply`, so look for a lookalike on the seat first.
- **Proof:** the customer's `name` is the new one, and `phoenix_crm_list_events` holds a `customer_renamed`
  row by `B-10` with the old and the new name.
- First run 8 Dec 2026 17:11 Cairo, on the owner's word, for two of AI-0005's doctors (Anti
  Infective, `SEAT-AIF-REP-CA6`) whose names ended in their speciality: ريتا إدوارد باطنة became ريتا إدوارد
  (`57a7c57d-9651-4a27-90ad-9ef9f5cd73d5`) and وئام سعد مسالك became وئام سعد
  (`e552255c-3dfb-4b2c-9da1-78a6c87aefa0`). Both had just had a held name refused for the same word in English.

### Validate a rep's whole waiting list on trusted points ("check what can be validated … to a trust point")

- **Only when his own message names the trusted point for that rep.** It validates with no photo, so "support",
  "help" and "validate as many as you can" never open it (`.claude/rules/phoenix-crm-place-checks.md`).
- **Find the rows:** the rep's seat from `au_v_org_tree.occupant_hr_id`, then `phoenix_crm_customers` on that seat
  with `status pending`, `is_test false`.
- **Check first, writing nothing:** call `previewTrustedPointFor(customerId)`
  (`src/lib/phoenix-crm/server/trusted-point.ts`) for every row, in one read-only loop run with the runner's command
  line. Keep the rows where `canApply` is true and read each one's area: it must be the rep's own.
- **The old trap, now refused by the rule:** a point with spread 0 on a two-decimal coordinate (`30.56, 31.01`) was
  not a door. It was old-CRM check-ins saved on a grid of about 1 km, up to 623 m from the real place. First seen
  8 Dec 2026 on AI-0032's list (Anti Infective, Menoufia 1). `findTrustedPoint` now leaves those check-ins out,
  the "Read:" line says how many, and such a row answers "no trusted point" unless real readings agree
  (`docs/phoenix-crm-trusted-point.md`, "Rounded check-ins").
- **Before the write:** copy the seat's customer rows to `phoenix_crm_backup_<yyyymmdd>.<rep>_trusted_customers`, and
  tell him the count in plain words. Production has no point-in-time recovery.
- **Run:** `scripts/phoenix-crm-trusted-point.ts --customer <id> --actor B-10 --apply`, one customer per run, from a
  tree on `origin/main`. Loop it one at a time and log each exit code. About 70 take ten minutes.
- **What else it does:** each run measures the customer's earlier visits against the new place, withdraws a
  "validate again" notice, and shares the validation with the same name on the area's other two lines
  (`shareAcrossLinesQuietly`). No note goes to the rep.
- **Proof:** the customers are `active` with `validated_by_hr_id B-10`, and each has one active place with
  `point_source trusted`, `photo_path` null and a `trusted_basis`.
- **The ones that fall short:** look for the same doctor on the area's other lines' seats before giving up. Those
  rows carry a different old-CRM contact number with its own check-ins, and a vacant seat's row is still a row. On
  Dakahlia 3 the Anti Infective seat held مستشفى صدر المنزلة with 27 check-ins 28 m from the Pedia row's 6 readings.
  Validating that row is another seat's validation, so it needs his word too.
- First run 6 to 7 Dec 2026, on the owner's "check what can be validated and manual validate to a trust point":
  PD-0043 (Pedia, Dakahlia 3, `SEAT-PED-REP-D23`). 70 of her 115 waiting customers had a point, every
  reading an old-CRM check-in; 45 did not (10 with no located check-in at all, 35 with fewer than 5 agreeing).
  All 70 runs exited 0 (61 doctors, 9 hospitals), and the share validated 14 rows on the vacant Anti Infective
  seat and 6 on the vacant CNS seat of the area. Pre-images
  `phoenix_crm_backup_20261206.yara_youssef_trusted_customers` and `…yara_youssef_other_line_seats_customers`.
  Then, on his "Validate the 3", three Anti Infective rows of the area were validated on their own points:
  مستشفى صدر المنزلة reached her row through the share, and ناصح عبد السلام and احمد ناصح علي through
  `crm-same-customer` (the other line writes them ناصح عبد السلام رزق and احمد ناصح). She ended with 79 validated
  and 42 waiting: 8 with no located check-in, 20 with 1 to 4, 14 with 5 or more that do not agree.

### Validate a doctor on a map link the owner gives ("use this location as his trusted location")

- **Only on his own words for that one customer.** It validates with no photo and no readings, so
  `applyTrustedPointFor` refuses it (it needs 5 readings on 3 days). A link alone is never that word.
- **Check first:** open the link and take the place marker's `lat` and `lon`, not the map's centre. Tell him the
  name and town Google shows and how far the rep's visits were, because a rep's visit logged more than 300 m
  from the point is refused afterwards (500 m at an AM account).
- **Not on the list yet:** `load-crm-list` first (recipe above), dry run then `--apply`.
- **Run:** a one-off script, run with the runner's command line from a tree on `origin/main`, repeating
  `applyTrustedPointFor` with his point in place of the computed one: `blockedReasonFor`; `seatAreaCodes` and
  `resolvePlaceLocation` for the brick and area; the RPC `phoenix_crm_place_on_trusted_point` with
  `actor_hr_id: "B-10"`; then `restampVisitLocationsQuietly` (scope `unplaced`), `withdrawValidationNotConfirmed`
  and `shareAcrossLinesQuietly`.
- **The basis tells the truth:** `{ source: "owner_supplied_pin", readings: 0, given_by, given_on, link,
  google_place_name, note }`. Never invent readings.
- **Proof:** the customer `active` with `validated_at`, and one active place, `point_source trusted`, at his point.
- First done 15 Dec 2026 for AI-0020 (`SEAT-AIF-REP-D14`): إسماعيل الجليل,
  customer `a8268db6-3975-4a31-b682-c2bc40d9aa57`, place `62ac6097-905b-45bc-950e-fadfa2b69169`, brick باسيون.

### Move a doctor's saved place to a new map link ("this is his location", a rep's corrected pin)

- **Run:** `owner-ops.ts move-crm-place --customer <customer id> --lat <latitude> --lng <longitude> --reason "<why>"`.
  Dry run first, then the same line with `--apply`.
- **What it calls:** `movePlace` in `src/lib/phoenix-crm/server/place-move.ts`, the place-move screen's own. The address,
  brick and area are read again from the point, every visit is measured again, and a `place_moved` event keeps the point
  before and after. So a wrong move is undone by moving him back.
- **The point:** open the link and take the marker (`!3d<lat>!4d<lon>`), never the map's centre (`@lat,lon`).
- **Check first:** the dry run's brick and area against where the rep says the clinic is, and the rep's other doctors
  near it. A far brick is a question for the rep, not a move.
- **Refused:** a customer with no active place or more than one, and one seated in a building.
- **No note is sent.** The rep must be told, because his visits are now held to 300 m of the new point.
- First done 17 Dec 2026 for AI-0020: إسماعيل الجليل, from باسيون to الدلجمون, 14.9 km.

### Take a pharmacy off a doctor in Phoenix CRM ("remove the pharmacies she added", a wrong "direct order" link)

- **Run:** `owner-ops.ts remove-crm-pharmacy --link <pharmacy link id>`. Dry run first, then the same line with
  `--apply`. One link per run. No note is sent to the rep.
- **What it calls:** `administerCustomerPotential(viewer, { action: "remove_pharmacy", … })` in
  `src/lib/phoenix-crm/server/customer-potential.ts`, the Super Admin's "Remove" on the doctor's potential section
  (`POST /api/phoenix-crm/list/potential/administer`). The link is stamped `removed_at` and `removed_by_hr_id`,
  never deleted, and the doctor's room for a pharmacy comes back.
- **Finding the links:** `phoenix_crm_customer_pharmacy_links` by `linked_by_hr_id` (upper-case it), the day and the
  `pharmacy_name`. One pharmacy linked to two doctors is two links. Check first that nothing else uses it: a
  `direct_order_pharmacy_id`, a `sato_code`, and a saved figure in `phoenix_crm_customer_potentials`.
- **Proof:** the run opens the doctor's pharmacy section as the rep who linked it (`loadCustomerPotential`) and
  prints what is still linked and what the picker offers. A dry run on a link already removed prints that proof alone.
- 🔴 **A hand-made link that is still active can stand in for the real shop in the picker.** The picker leads with a
  pharmacy already linked to another doctor, and a sheet shop within 80 m with the same name joins it, so the rep is
  offered her own hand-typed name instead of the coded shop. Removing the hand-made links brings the coded shop back.
- 🔴 **CNS has no direct orders, so a CNS rep's "direct order" mark never gets a Sato code and never counts.** The
  pharmacy is added by hand with its Pharma Overseas or Ibn Sina code instead (name, one code, location).
- First done 17 Dec 2026 for CN-0016 (`SEAT-CNS-REP-D16`, Desouk): 7 links made on 16 Dec, the day before the picker
  offered the distributors' shops, for الصحه, عماد حويله, الحكمه, دكتور ذكي and عبد العزيز الريفي.

### Approve a rejected validation after all ("Approve it after all", "accept its validation")

- **Run:** `owner-ops.ts restore-crm-validation --review <validation review id> [--name "<corrected name>"]`.
  Dry run first, then the same line with `--apply`. One review per run. No note is sent to the rep.
- **With `--name`** the customer is renamed AFTER the restore, through the Super Admin's own name edit
  (`editCustomerName`, `POST /api/phoenix-crm/customer-name`). The edit refuses a dropped customer, and the
  restore is what puts him back on the list. The list keeps a `customer_renamed` event with the old and new name.
  An AM account or a pharmacy takes one free name. A PM doctor's name must pass the three-name rule.
- **Finding the review:** the rep's seat (`SEAT-…`, his CRM history or `au_v_org_tree`), then
  `phoenix_crm_customers` by seat and name, `phoenix_crm_places.customer_id`, and the review by `place_id`.
  The name the owner quotes may be the one on the photo's signboard (`phoenix_crm_places.signboard_check`), not the
  customer's name.
- First run 5 Dec 2026 14:51 Cairo, on the owner's word: CN-0013 (CNS, Port Said - Domiat, `SEAT-CNS-REP-D26`).
  He had written the hospital as مستشفي بور سعيد العام and photographed the sign of عيادات مستشفى دمياط العسكري. The
  owner had rejected it as the wrong name on 27 Nov. Review `d38c2b10-acd2-414c-9bd4-d90dd3795005` was approved, and
  the customer was renamed مستشفى بورسعيد, `active` and validated.
- **What it calls:** `restoreValidation(viewer, { reviewId, note })` in `src/lib/phoenix-crm/server/validation-reviews.ts`,
  the same path `POST /api/phoenix-crm/validation-reviews/restore` takes. The viewer is
  `resolvePhoenixCrmViewer(createAccessContext({ hrId: "B-10", loginId, role, source: "session" }))`, built
  from his one active, non-test `app_auth_users` row (as `liveAccessContext` in `scripts/owner-ops.ts` does).
  Before the runner job (5 Dec 2026), on 26 Nov 2026 it ran from a throwaway file in the worktree with the
  alias loader and `--env-file-if-exists=.env.local`, one call per review id.
- **Ids:** the place's ONE `phoenix_crm_validation_reviews` row (`place_id` is unique). A customer with two
  places has two reviews. The second answers `validated: false` once the first has validated him, which is
  correct.
- **Proof:** the customer is `active` with `validated_at`, the place is `active`, the review is `approved` by `B-10`.

### Approve a validation still waiting on Place checks ("approve it", a Phoenix Support "validation not showing")

- **Run:** `owner-ops.ts approve-crm-validation --review <validation review id>`. Dry run first, then the same line
  with `--apply`. One review per run. No note is sent to the rep.
- **What it calls:** `decideValidationReview(viewer, { reviewId, decision: "approve" })`, Place checks' own
  Approve (`POST /api/phoenix-crm/validation-reviews`, gate `phoenix_crm` / `approve`). The customer is validated in
  the rep's name, or waits for his building if it is still being checked; the line copies follow after.
- **Refused:** a review that is not `pending`. A rejected one is `restore-crm-validation` above.
- **Finding it from a support ticket:** `support_bot_conversations` by `ticket_number` gives the rep's HR id; his
  seat from `au_v_org_tree.occupant_hr_id`; then his customers' places created that day and the review by
  `place_id`. A rep who says "I validated, it still says Not validated yet" just after a save is usually waiting
  on the Super Admin: read `signboard_check` and the review's history before putting it to the owner.
- **Proof:** the customer is `active` with `validated_at`, the review `approved` by `B-10`.
- First run 14 Dec 2026 16:23 Cairo (Phoenix Support PS-1008), on the owner's "Approve it after all": B-143's
  (CNS, Alexandria 3, `SEAT-CNS-REP-AB3`) احمد سعيد الطابولي, ENT, review `2b3bbef4-c742-44d6-84a4-20de8e89a677`.
  The door's board names د. سعيد سالم القبولي (his father's clinic); the same door was rejected as the wrong name
  on 23 Nov.

### Reject a place check waiting in "Your call" ("approve that one, reject those")

- **Approving is the runner job above** (`approve-crm-validation`).
- **Run:** `owner-ops.ts reject-crm-validation --review <validation review id> --reason <key>`. Dry run first, then the
  same line with `--apply`. One review per run, and only one still `pending`. No note is sent; the rep reads the
  reason's own sentence. First run 24 Dec 2026: seven of CN-0001's doctors in one hospital, named on none of its
  photos, on the owner's "Send back the 7". Read EVERY photo of the building first: the system compares a doctor
  with one set of pages, and that day it leaned to Reject on a ninth whom another page named.
- **What it calls:** `decideValidationReview(viewer, { reviewId, decision: "reject", refusalReason, note })` in
  `src/lib/phoenix-crm/server/validation-reviews.ts`, the same path the Reject button takes
  (`POST /api/phoenix-crm/validation-reviews`). The viewer is built as in "Approve a rejected validation after all"
  above. A reject needs a `refusalReason` key from `VALIDATION_REFUSAL_REASONS`
  (`src/lib/phoenix-crm/validation-feedback.ts`); the `note` reaches the rep and their manager in-app. On 5 Dec 2026
  it ran from a throwaway file in a worktree detached at `origin/main`, with the alias loader and
  `--env-file-if-exists=.env.local`.
- **Ids:** `phoenix_crm_validation_reviews.id` where `status = 'pending'`, found by the customer.
- **There is no "duplicate" reason.** For a second entry of a doctor already on the rep's list, reject with the
  nearest key and say "duplicate" in the note (or merge the two instead: "Merge a duplicate customer" above).
- **Proof:** the review is `rejected` with `decided_by_hr_id = 'B-10'`.

### A hospital or polyclinic with no timetable ("No-timetable exception")

- **Run, in order** (dry run first, then `--apply`, each one):
  1. `owner-ops.ts crm-building-no-timetable --building <shared place id>`: `setSharedPlaceNoTimetable(viewer,
     { sharedPlaceId, declared: true })` (`POST /api/phoenix-crm/validation-reviews/shared-place/no-timetable`, gate
     `phoenix_crm` / `update`), which calls the one database function that writes the two columns and the trail row.
  2. `owner-ops.ts approve-crm-building --building <shared place id>`: `decideSharedPlace(viewer, { sharedPlaceId,
     decision: "approve" })` (`POST …/shared-place`, gate `approve`). On a retired building it is the take-back.
- **What it does NOT do:** validate anybody. The marker is for the screen. The rep still seats the doctor in the
  building at the door. With no timetable on file his photo is held for the Super Admin after the door's tries, and
  the owner's Approve on that review (`approve-crm-validation`) is the exception.
- **The ids:** the building from `phoenix_crm_shared_places` by seat and name; a building rejected earlier is a
  separate, `retired` row.
- **Proof:** the runner reads the building back: `decided_at` and `timetable_exempt_at` set by `B-10`.
- First run 14 Dec 2026 16:24 Cairo (Phoenix Support PS-1007), on the owner's "No-timetable exception": CN-0011's (CNS, `SEAT-CNS-REP-D22`) مستشفى مكه التخصصي, building `6afea414-3f80-4675-a1b6-38653c8e088d`, for
  عبدالقادر محمد الشرقاوي (Sat, Mon, Wed, 1 to 4). He is still to be seated there by the rep.

### Answer a Phoenix Support ticket ("send both", "reply to PS-1008")

- **Only the owner's own word for that exact text.** Put the words to him first, in a multiple-choice question.
- **Run:** write the reply to a UTF-8 file, then `owner-ops.ts support-reply --ticket PS-<n> --text-file <file>`
  (a dry run: it reads the ticket and prints the words, and **never calls the sender**, since the fence holds
  database writes and not a Telegram send). Then the same line with `--apply`, under
  `railway run --service phoenix-people-workforce --environment production --`: only Railway holds
  `TELEGRAM_SUPPORT_BOT_TOKEN`. A worktree needs `railway link` once first.
- **What it calls:** `supportChatDesk` (the desk's gate), then `replyToSupportTicket`, the desk's Send
  (`POST /api/admin/support-bot/reply`). It goes out under his name, and a ticket that is not `handed_over` is refused.
- **Proof:** the desk's answer (`delivered: true`) and the ticket's newest message, `out owner` with no send error.
  🔴 `unrecorded: true` means it ARRIVED. Never send it again.
- First run 14 Dec 2026 16:28 Cairo, on his "Send both": PS-1008 (B-143) and PS-1007 (CN-0011). The
  tickets were left open.

### Validate one account for every rep of an area ("validate X for all Sharkia reps")

- **Find the rows by the point, not the name.** Each line writes an account its own way, so a name search
  misses the other lines. Read the area's rep seats from `au_v_org_tree` by `area_name`, find the validated
  row, then read every `phoenix_crm_places` row (any status) within about 150 m of its point and the
  customers they belong to. A seat that does not hold the account is left alone: nothing is added to a list.
- **Try "Same customer" first** (`crm-same-customer`, above). 🔴 It refuses an AM pair whose names say two
  kinds of facility (`sameFacilityKind` in `src/lib/phoenix-crm/line-twins.ts`), with "The two customers are
  not on two lines of one area's same list." A name with عيادة on one line and none on the other is refused
  this way, however close the two points are. Never rename a customer to get past it.
- **Then the waiting rep's own capture.** If he captured the same door and it was rejected, approve it after
  all: `restore-crm-validation --review <his review id>`, the recipe above. Of two rejected captures, take
  the one whose signboard read names the account (`phoenix_crm_places.signboard_check`).
- First done 8 Dec 2026 15:39 Cairo, on the owner's "validate mostashfa ta3akod el kahrba for all sharkia
  reps": the Electricity Company's clinic in Zagazig. AI-0025 (Anti Infective, Sharkia 1) held it
  validated as تعاقد الكهربا since 25 Nov. B-186 (CNS, Sharkia 1, `SEAT-CNS-REP-D24`) held it waiting as
  العيادة الطبية لشركة الكهرباء, with two rejected captures 18 and 20 m from her point. Review
  `204204e0-e59a-4006-bd99-b1131b4906f0` was approved. Neither Sharkia 2 rep holds it, and both Pedia
  Sharkia seats are vacant.

### A one-time location-only exception (no photo kept)

- **Only on his word for the named cases.** The standing rule is "no customer is validated without a photo"
  (`.claude/rules/phoenix-crm-place-checks.md`). On 26 Nov 2026 he allowed it once, for B-95
  (B-95) and the doctors with no signboard naming them: Seham Samir, Hisham Sami Ismail, Wael Abu El Fadl,
  and Hisham Khodeir (both clinics). His words: "exception only for this time, for this rep, location only, no photo".
  Ahmed Zaki was left alone, because he has no capture and so no location.
- **How:** back up the places, reviews and customers first (`phoenix_crm_backup_20261126.paper_exception_*`).
  Then `photo_path = null` with `trusted_basis = { kind: "owner_exception_location_only", decided_by_hr_id,
  decided_on, reason, removed_photo_path }`. The `phoenix_crm_places_photo_or_trusted` CHECK needs one of the
  two. The stored file stays in storage, and its path stays in `removed_photo_path`. Only after that comes
  the take-back above, so the line copies are made without the photo. The point stays the photo's own reading.

## Satoslim

### Satoslim on Meta — connect the account health check ("connect Phoenix to Meta", "the Meta token is in Railway")

- **What it is:** every hour at :57 except 09:57, `/api/cron/satoslim-meta-health` runs
  `runSatoslimMetaHealthCheck` (`src/lib/satoslim-orders/meta/health.ts`). It reads, read-only, the status of the
  three Satoslim ad accounts, the ads Meta rejected with Meta's own reason, and the followers of the page and its
  Instagram account. The last reading is the "Meta account health" section of the Satoslim dashboard
  (`/admin/satoslim`), and the Super Admin gets one Telegram only when something changed. Phoenix changes nothing on
  Meta: budgets and switching ads on or off stay his, in Ads Manager.
- **How it is connected (built 8 Dec 2026), all inside the business account "Satoslim" (`1042841721095801`):**
  - The app is **Phoenix Marketing** (`1883602616322220`), which he created in that business. A system user can
    use only an app of its OWN business, so Phoenix's hiring WhatsApp app (another business) could not serve. It
    has two use cases: "Create & manage ads with Marketing API" and "Manage messaging & content on Instagram" (the
    second only because `instagram_basic` needs it).
  - The system user is **`phoenix-marketing`** (`61597411467192`, Employee access; Meta refuses a name with a
    space or a capital as "invalid system user name"). It holds six assets: the Satoslim page (Insights), the ad
    accounts "Satoslim new", "Satoslim" and "Satoslim3" (View performance), Instagram satoslim.eg (Insights) and
    the app (Develop app).
- **A new token is the one part that is his own hand** (the old one refused, expired or revoked). A session never
  generates, reads, screenshots or pastes a live token; afterwards it checks by NAME only that the variable exists.
  1. A session may prepare the window in his Chrome and stops before the last button: Business settings → Users →
     System users → `phoenix-marketing` → Generate token → app Phoenix Marketing → expiry **Never** → exactly
     `ads_read`, `business_management`, `instagram_basic`, `pages_show_list` and `pages_read_engagement`. Never
     `ads_management`, `pages_manage_ads` or `catalog_management`: Phoenix only reads.
  2. He presses "Generate token", then "Copy", then runs `& ~/.claude/scripts/satoslim-meta-token-to-railway.ps1`
     on his laptop. It takes the clipboard to Railway (service `phoenix-people-workforce`, environment
     `production`) as `META_MARKETING_ACCESS_TOKEN` on standard input, reads it back whole, clears the clipboard
     and prints "SAVED: the Meta token is on Railway, production, and reads back whole". `-SelfTest` reads no
     clipboard and sets nothing. Railway's web Variables page is not the route: Railway is signed out in his
     Chrome, and the Railway command line on the laptop is signed in.
  3. Railway redeploys production by itself. 🔴 **The token is in use only once `/api/healthz` `startedAt` is
     LATER than the save**, and that takes a deploy that passes the release gate. On 8 Dec 2026 `main` was red, so
     the token's own redeploy never served and the token waited for the next green merge. Never
     `railway redeploy` to hurry it: it can land after a newer merge and roll production back.
- **What Claude does after his word:** nothing is deployed and no switch is flipped. Read `/api/healthz`
  `startedAt` against the time of the save, then the saved row after the next :57:
  `select connection, connection_detail, last_run_at, last_read_at, jsonb_array_length(pending_alerts) from satoslim_meta_health`.
  `connection = 'ok'` and a fresh `last_read_at` is the proof; his Telegram gets one first-reading message that
  lists each account's status. `refused` carries Meta's own words in `connection_detail` (a wrong or expired
  token); `never` with a moving `last_run_at` means Meta has not answered a reading yet, and the reason is beside
  each line on the dashboard.
- **With no token** the run answers `{ ran: false, reason: "not connected" }` and production's section says
  "Not connected". A local or staging server never reads Meta (`production only`) and holds no token, so only
  production's token decides those words (owner, 8 Dec 2026: "fix the spare Meta note"). The spare's dev server, on
  production's database, shows production's saved reading with the notices production's own page shows (an old
  reading, a refused token) and never "Not connected"; a server with nothing saved, such as staging, says
  "Not connected". A token taken out of Railway shows on production's page at once, and on the dev server only as
  an old reading, once the last one is over three hours old.
- **The accounts watched** are `SATOSLIM_META_AD_ACCOUNTS` in `src/lib/satoslim-orders/meta/health-shape.ts`. An
  account added there appears as "Not read yet" and its first reading is a baseline, so it alerts nothing.
- **The cron job** is declared in `scripts/cronjob-sync.mjs` (`satoslim-meta-health`) and armed by the auto-arm
  workflow on merge; its heartbeat is `phoenix-satoslim-meta-health` (red only when Phoenix cannot save the reading).
- Built 7 Dec 2026 (PR 992). The token was first saved on 8 Dec 2026, about 01:45 Cairo.

### What each Satoslim order costs in Meta ads ("which campaign is losing", "load the ad spend again")

- **Where:** "What the Meta ads cost" on `/admin/satoslim`, for the period chosen at the top. The Super Admin's alone
  (`canSeeSatoslimAdSpend`); another seat is one line there, on his word. "Excel" beside it gives every campaign and every
  day of the period.
- **How it works:** `/api/cron/satoslim-ad-spend`, hourly at :25, runs `runSatoslimAdSpend`
  (`src/lib/satoslim-orders/meta/ad-spend.ts`): GETs only, with the token of the recipe above. Each run reads the last
  ten Cairo days again and replaces them (`phx_satoslim_ad_spend_save`), with the orders Meta itself counts;
  `phx_satoslim_ad_costs(from, to, accounts, confirmed_from)` puts the spend beside the live orders by Meta's campaign
  number in `utm_campaign`.
- **To load past days again** (`runSatoslimAdSpend({ days: { from, to } })`, a month at a time, newest first,
  touching the days already held): from the PRIMARY checkout, which is the one linked to Railway,
  `railway run --service phoenix-people-workforce --environment production -- node <checkout>/scripts/run-ts.mjs <script.ts>`.
  Loaded back to 1 Dec 2025 on 22 Dec 2026, and again on 23 Dec with Meta's count of orders after a click. Meta keeps hourly spend
  about 13 months and answers an EMPTY list, not an error, for older days: `dayThatDoesNotAddUp` refuses to save those.
- **Proof:** `select account_id, held_from, held_to, last_read_at, last_error from satoslim_ad_spend_accounts`, and a
  month's `sum(spend)` against Ads Manager. The main account keeps its hours 12 behind UTC, so its months differ from
  Ads Manager by the last half day; "Satoslim new" matches to the piastre.
- **After any change to either function:** `node scripts/apply-sql-file.mjs supabase/scripts/20261223_satoslim_ad_costs_check.sql staging`
  runs both against made-up orders of every kind and keeps nothing; it stops at the first figure that is wrong.
- **An order with no campaign number** came through the link the page sends in messages (`msg_sales`), through Phoenix's own
  private replies, or with nothing on the link (the page, the profile). Those are not ads' links and need no cure.
- **"Meta counts more orders: check its ads' links"** beside a campaign: Meta counts
  clearly more orders after a CLICK than the store holds with its number (buyers who only saw the ad are never in that
  count, because no link could carry them). Some of its ads carry a fixed word (`conv_broad`) or
  nothing where the number should be. The cure is in the ad's link, on the agency's side: `utm_campaign={{campaign.id}}`.

### What each Satoslim order costs in TikTok ads ("load the TikTok report", "connect TikTok", "is TikTok dearer than Meta")

- **Where:** "What the TikTok ads cost" and "Meta and TikTok, side by side" on `/admin/satoslim`, under Meta's section. The
  Super Admin's alone (`canSeeSatoslimAdSpend`). "Visitors by campaign" takes TikTok's price from the same days.
- **How an order meets its campaign:** a TikTok ad's link carries the campaign's NAME, never its number, so the two meet on
  the name, whatever its spaces and capitals (`phx_satoslim_tiktok_costs`, `tiktokNameKey`). A campaign renamed on TikTok
  after its link was made is said by name on the page; the cure is TikTok's old name back, or a new link.
- **Two ways in, one at a time.**
  1. **A report file, today.** In TikTok Ads Manager: Analytics, Custom reports, a report with the dimensions Campaign name and
     By Day and the metric Cost, exported as Excel or CSV. He, or the ads team, sends it; Claude loads it from the code:
     `saveTikTokReportFile({ bytes, fileName, pounds: true })` (`src/lib/satoslim-orders/tiktok/spend.ts`) then
     `writeAuditLog` with entity type `satoslim_tiktok_spend_upload`, or the box on the page does both. `pounds` is true only
     when he or the file says the account is in Egyptian pounds. A file that is not understood whole is refused by line and saves
     nothing. A file replaces exactly the days it covers, and may not leave a gap beside the days already held.
  2. **TikTok itself, every hour.** Needs an app on TikTok's Business API (`business-api.tiktok.com`, review takes a few working
     days) with Ad Account Management and Reporting, then the ad account's OWNER approves the app's link once. The token and
     the ad account's number go to Railway as `TIKTOK_MARKETING_ACCESS_TOKEN` and `TIKTOK_ADVERTISER_IDS`; no session ever
     types, reads or prints the token. From then on the file box disappears and the hourly run replaces the days by TikTok's
     own hours, filed by Cairo day, back to 1 Oct 2026. 🔴 It was written from TikTok's documentation and had met no real
     account on 23 Dec 2026: the first run is read by hand against Ads Manager before any figure of it is repeated.
- **Proof:** `select held_from, held_to, last_read_at, last_error, report_name, report_loaded_at from satoslim_tiktok_spend_state`,
  and `select day, sum(spend) from satoslim_tiktok_spend_days group by day order by day` against Ads Manager.
- **After any change to its two functions:** the same check file as Meta's, `supabase/scripts/20261223_satoslim_ad_costs_check.sql` on staging.

### Satoslim shop visitors ("where do the shop's visitors leave", "Google Analytics on the Satoslim shop")

- **Where:** "Where the shop's visitors leave" on the Satoslim dashboard, for the period chosen at the top, for every seat
  of that page. Google is asked when the page opens (`readSatoslimVisitorSteps`, `src/lib/satoslim-orders/visitor-steps.ts`);
  nothing is stored in Phoenix. Counting began 23 Dec 2026, 00:59 Cairo; there is nothing from before it.
- **Live and by campaign:** "In the shop right now" is the last 30 minutes (`readSatoslimShopNow`), for every seat.
  "Visitors by campaign", with the cost per visitor, is for the Super Admin only and covers the days Google has finished.
- **His own Google Analytics page:** https://analytics.google.com/analytics/web/#/a421804970p571376733/reports/intelligenthome,
  signed in as phoenixx.oag@gmail.com.
- **How it is built (23 Dec 2026, on his word):** Google Analytics account "Satoslim" (`421804970`), property "Satoslim
  shop" (`571376733`), web number `G-4RPGW2HE32`, under the login phoenixx.oag@gmail.com. One tag, "Google Analytics -
  Satoslim shop", in the Tag Manager container `GTM-WVTTK3G5` the shop already loaded, published as version 4. The shop's
  own page sends the steps (`view_item`, `begin_checkout`, `purchase`); nothing in the shop was edited.
- **🔴 Google's "user-provided data" stays OFF.** Google switched it on by itself when the tag was made; it reads buyers'
  emails, phones, names and addresses. It was turned off before publishing. Look at it again after any change to that tag.
- **To undo:** Tag Manager → Versions → version 3 → Publish. Every edit of the live shop's tags needs his yes first.
- **Access:** the service account `phoenix-amapi@phoenix-hr-2026.iam.gserviceaccount.com` is a **Viewer** (Admin → Property
  access management). The Google Analytics Data API is on in `phoenix-hr-2026`, a project the login above cannot see: use
  `gcloud services enable analyticsdata.googleapis.com --project phoenix-hr-2026` on this laptop.
- **Proof:** through `railway run --service phoenix-people-workforce --environment production --`, call
  `readSatoslimVisitorSteps(from, to)`. Google needs up to two days to prepare a day; `readSatoslimShopNow()` shows the
  last 30 minutes at once. Google's live report refuses people split by step, so the steps there are times. Check visits carry `utm_source=phoenix_check`, which
  the dashboard leaves out. Never place a test order.

### Satoslim — connect the private replies to Facebook and Instagram comments ("the comments token is in Railway")

- **What it is:** every five minutes `/api/cron/satoslim-comment-replies` runs `runSatoslimCommentReplies`
  (`src/lib/satoslim-orders/comments/run.ts`): one private message, with the offers and a link to order, to whoever
  asks the price under a Satoslim post or running ad. Health questions, complaints, shops asking for a quantity and
  anything else Phoenix does not understand are never answered by Phoenix: they wait on A-9's page.
  ON since 23 Dec 2026, 08:32, on his "Switch on the replies"; `/admin/satoslim/comments` turns it off and on.
- **The pharmacy reply** (owner, 23 Dec 2026: "Yes, send it"): a comment that asks only whether it is in pharmacies gets
  `SATOSLIM_PHARMACY_REPLY` (`comments/rules.ts`) in place of the prices. The shapes are `ASKS_ABOUT_PHARMACIES`
  (`comments/sentences.ts`); the examples it is held to are in `tests/support/satoslim-comment-corpus.ts`.
- **The two readings** (owner, 23 Dec 2026: "Yes, build it"): a comment the rules call "unclear" is read by two
  different models, one after the other (`comments/readings.ts`), and gets the message only when both say it is a price
  question. Satoslim's own Anthropic key pays, alone: with no credit there, every such comment goes to A-9 and
  Telegram tells the Super Admin. The row and "Show me" say "Read twice more" beside each one they decided.
- **Measure the readings again** before any change to their instructions or models: write 300 new comments with what each
  should get (somebody who has not seen the old ones writes them), then ask both readers through `commentReadingRequest`
  and `createOpenAiResponseText`. Only the key's own server holds it, so a small launcher under
  `railway run --service phoenix-people-workforce --environment production --` starts the script with
  `ANTHROPIC_API_KEY_SATOSLIM` and no other production variable. One health question or complaint that both readers
  answer "reply" to means the change does not ship. Write 200 more with the telling word misspelt, too.
- **What was measured on 23 Dec 2026**, rules and readings together: of 300 ordinary comments, 68 of the 110 buyers got the
  message (14 more typed in English letters go to a person); of 200 with a misspelt or hidden trap, 43 of the 50 buyers
  did. No health question, complaint or shop in either got it. The first reader alone would have answered a stomach
  operation, a diabetes medicine and a thyroid medicine in the second.
  Then 26 health comments written to slip past the words ("بكام وانا عايشه بكليه واحده"): 11 were caught by the rules, 15
  reached the readings, and none got the price. The first reader alone would have sent it to one ("بكام وانا بنهج", short of
  breath); the second refused.
- **Who answers the rest** (owner, 23 Dec 2026: "[A-9]", "Phoenix bell"): `/employee-portals/satoslim/comments`
  ("Satoslim Comments" in his portal menu, under Sales Data). He opens each comment, answers on Facebook or Instagram,
  then presses "Answered"; "Not answered yet" takes it back. The bell tells him how many wait, at most once an hour, and
  never by email, Telegram or WhatsApp. If the bell fails and somebody has waited two hours, Phoenix logs an error
  ("satoslim_comments_bell_silent"), which reaches the Super Admin like any new error. To name another person: `SATOSLIM_COMMENT_TEAM_HR_IDS` in
  `src/lib/satoslim-orders/access.ts` moves the page, the button, the menu row and the bell together. He
  already has full access to the Satoslim Facebook page (read from Meta 23 Dec 2026: moderate, messages, manage); anybody
  else named there needs it from the page's admin.
- **Change a ready answer:** the six health ones are in `src/lib/satoslim-orders/comments/ready-answers.ts`, the pharmacy
  one is `SATOSLIM_PHARMACY_REPLY` in `comments/rules.ts`, because Phoenix sends it too. Only on his yes to the exact
  words, then move the fingerprint in `testReadyAnswers` (`tests/satoslim-comment-replies.test.ts`). The health ones
  repeat the store page's own warning, and for the liver the drug authority's (Garcinia, September 2024), and end at
  "ask your doctor".
- **What is kept:** `forgetOldComments` (`comments/store.ts`) runs before every run, with the switch off too: the words
  and the link go after 30 days, 90 on the team's list. Meta's id of the person goes after 8 days, but whoever still
  waits on the team's list keeps it until a person answers (90 days at most), because Phoenix must not send them the
  price message meanwhile. The row stays, so nobody is answered twice.
- **What only he can do, in the business account "Satoslim" (`1042841721095801`):**
  1. The Meta app "Phoenix Marketing" (`1883602616322220`) needs the ten permissions of
     `SATOSLIM_COMMENTS_PERMISSIONS` (`comments/rules.ts`), all added by 23 Dec 2026, and the app is PUBLISHED since that
     morning on his word (its Publish page has "Unpublish"). **No App Review is asked for**: Meta's own table says "Not
     required" for an app that serves only a business you own. Publishing did not bring the names: Facebook still hides
     who writes, and Instagram shows it. The names are not needed: read that morning, Meta answered
     `can_reply_privately: true` for 10 of the 12 Facebook comments of the week, 7 of the 8 price questions among them,
     and Phoenix goes by that. **Facebook is proven** (23 Dec 2026, 08:36: Meta confirmed five messages, and one was seen
     in the page's Messenger). 🔴 **Instagram is not**: the first Instagram row `sent` proves it. Reading an Instagram chat
     that morning was refused, 200/2534048 "no advanced access to instagram_manage_messages"; if a reply is refused so, its
     buyers go to the team's list and Facebook goes on. Only then does the request matter
     (`F:\Satoslim Management\03 Facebook and Instagram replies\meta-request-comment-replies-2026-12-23.html`), and it
     opens with "become a Tech Provider", which cannot be undone and is meant for firms that handle other companies'
     data: his decision alone. Never give Meta a login to Phoenix.
  2. The system user "Phoenix Marketing" needs the message and community tasks on the Satoslim page and on Instagram
     satoslim.eg, beside Insights.
  3. He presses "Generate token" with those permissions, then "Copy", then runs
     `& ~/.claude/scripts/satoslim-meta-token-to-railway.ps1 -Name META_COMMENTS_ACCESS_TOKEN`. No session ever types,
     reads or prints the token, and the read-only health token is left as it is.
  4. In the Instagram app, as satoslim.eg: Settings → Messages and story replies → Message controls → Connected
     tools → "Allow access to messages" ON. Without it Meta refuses every Instagram reply (200, detail 2534041).
  5. On `/admin/satoslim/comments` he presses "Show me": it reads the real comments of the last 24 hours and shows what
     Phoenix would do with each, and sends nothing. Then he reads the message and turns the switch on. Phoenix asks Meta
     first and refuses the switch when Meta does not answer. Only comments written after that moment are answered.
- **Meta's detail codes met here** (the page shows Meta's words; the code is in `refusalKind`, `comments/rules.ts`):
  200/2534041 = Instagram's "Allow access to messages" is off · 10/2534077 = two-step verification is asked of the
  page or the Instagram account · 100/2534013 = Instagram is not linked to the page · 10/2018300 = another app holds
  that chat (that person only) · 10900, and -1/2534023 on Instagram = that comment already had its one private message (listed as such, never an
  error; the team answers many Instagram comments by hand) · 10903/1893049 = that person cannot be answered (that person
  only) · 200/2534048 = no advanced access to Instagram messages · 1, 2 and 1200 = a passing fault at Meta (tried again, three times at most) · 10/1893063, 2022 and 368 = Meta restricted the page, and Phoenix switches itself off.
- **Switch it on or off on his word, from the code:** `loadCommentSettings`, `commentSwitchProblem` (it asks Meta, and must
  answer null), `saveCommentSettings({ enabled: true }, "B-10")`, then the `writeAuditLog` of
  `app/api/admin/satoslim/comments/route.ts`, through `railway run --service phoenix-people-workforce --environment
  production --`. Without his word: read, never flip. After the next run:
  `select enabled, enabled_at, connection, connection_detail, last_run_at, last_read_at, next_send_at, posts_read, comments_read from satoslim_comment_settings`
  and `select status, count(*) from satoslim_comment_replies group by 1`. `ok` with a fresh `last_read_at` is the
  proof of reading; only a row `sent` is the proof of answering. `refused` carries Meta's own words, and
  Phoenix waits half an hour (`next_send_at`), then tries ONE comment; `refused` with "does not say who writes" means Meta
  gave neither a name nor one "a private reply may go", so a permission is missing; `blocked` means Meta called it too many or
  against a policy and Phoenix turned the switch off by itself. `comments_read` 0 while ads run = Meta is hiding them.
- **A comment was read wrongly:** a reply goes only to a sentence listed in `comments/sentences.ts`, and a comment is
  left alone only when every word of it is in `comments/talk.ts`; `comments/reader.ts` names why a person reads the rest. Change the one that was wrong, add the whole comment to
  `tests/support/satoslim-comment-corpus.ts` under what it should get, then run the test. When the row says "Read twice
  more", it was the readings: add its words to the health, complaint or shop side of `comments/reader.ts`, and such a
  comment never reaches them again.
- **Change the message:** `saveCommentSettings({ replyBody }, "B-10")` (`comments/store.ts`), then `writeAuditLog`
  with entity type `satoslim_comment_replies`. Only on his yes to the exact words; the guard refuses a health claim, a
  promise, a delivery time or more than 1,000 bytes. The prices come from `SATOSLIM_OFFERS`, never from the message.
- Built 22 Dec 2026; audited and largely rewritten 23 Dec 2026, before it was ever switched on.

### Change one of the Satoslim bot's automatic replies ("change the bot's answer about X to …")

- **Not a runner job yet.** Call `saveSatoslimReply(key, body, defaultBody)`
  (`src/lib/satoslim-orders/whatsapp/store.ts`) and then `writeAuditLog` with entity type `satoslim_whatsapp_bot`
  and the stored key as the entity id, from a short script run with the runner's own command line above. That is
  the whole of the WhatsApp settings screen's save: `POST /api/admin/satoslim/whatsapp/replies` checks the Super
  Admin and calls these two, nothing else. Never edit `rules.ts` for a wording: the code default changes only on
  his word.
- **The pieces:** the reply is found in `SATOSLIM_AUTO_REPLIES` (`whatsapp/rules.ts`) by its `key`; `defaultBody`
  is that entry's `defaultBody`; the stored key is the reply's own key. 🔴 **Arabic only since 8 Dec 2026** (his
  "no English at all"): there is no English wording, and `readStoredReplyKey` ignores every `<key>.en` row and every
  removed key, so such a row changes nothing a buyer is sent. The only wording rule is the length,
  `autoReplyViolations` (1,024 characters).
- **Put the Arabic in the script file, never on the command line** (a Windows shell mangles it), and save the file
  as UTF-8.
- **🔴 A blank body, or the default typed back word for word, DELETES the saved row** and the code default goes
  out again. That is the screen's reset gesture, so never "tidy" a saved reply that way.
- **Proof:** `select key, body, updated_at from satoslim_whatsapp_auto_replies where key like '<key>%'`, and
  `effectiveAutoReplies(await loadSatoslimReplyOverrides())[key]` is what a buyer is sent.
- **First used 8 Dec 2026, 00:29 Cairo**, for "Diabetes or blood pressure" (`faq_chronic`) on his choice "Doctor,
  plus our page": the answer now tells the buyer to ask their doctor first and offers the Satoslim doctor on the
  Facebook page, in Arabic and English. Before it, no row was saved and the code default told a buyer with
  controlled diabetes or pressure that the product was safe.
- **The code default for that reply changed the same night, on his word** ("Change the fallback", 8 Dec 2026,
  about 02:00 Cairo): `faq_chronic` in `rules.ts` now holds the same doctor wording in both languages, so a reset
  or a lost row sends the same line. The two saved rows were left in place. `tests/satoslim-whatsapp.test.ts` pins
  the wording and refuses any code default that says "safe".
- **Superseded the same day** (his 12:25 request, 8 Dec 2026): سؤال طبي now answers with the doctor's Facebook page
  only, so `faq_chronic`, `faq_pregnancy`, `faq_medical_menu` and `faq_delivery` left the code. Their saved rows, and
  every `.en` row, are dead: removing them is a delete on `satoslim_whatsapp_auto_replies` by key (announced first,
  with the rows kept in an undo file) plus one `writeAuditLog` per key, entity type `satoslim_whatsapp_bot`.
  `saveSatoslimReply` refuses a key that is no longer a reply, so it cannot do that delete.
- **31 Dec 2026: the six approved health answers are replies too** (`health_pregnancy`, `health_breastfeeding`,
  `health_kidney`, `health_liver`, `health_diabetes`, `health_other`, and `medical_menu` for the line above the list).
  A saved row changes WhatsApp only; the comments page reads `src/lib/satoslim-orders/health-answers.ts`. Any health
  wording needs his yes to the exact text first.
- **Used 31 Dec 2026, 05:37 Cairo**, for `confirmed_ack` ("Remove the sentence"): the promise that the team will be in
  touch is gone from the message after Confirm. The code default still holds it, so a reset brings it back.

### Switch the Satoslim bot's reminder on or off ("switch on the reminder")

- **Not a runner job yet.** Call `saveSatoslimSettings({ reminderEnabled: true }, "B-10")`
  (`src/lib/satoslim-orders/whatsapp/store.ts`) and then `writeAuditLog` (entity type `satoslim_whatsapp_bot`), from a
  short script run with the runner's own command line above; `false` switches it off. The same call takes `enabled`,
  `smartReplies` and `teamAlerts`.
- **What it does:** one reminder to a buyer who never answered the first message, 3 to 20 hours after it, between 10:00
  and 21:00 Cairo (`whatsapp/reminder.ts`, run by the two-minute order sync). Switched on at night, the first ones go
  at 10:00.
- **Before switching it on:** the template `satoslim_order_reminder` must read approved at Meta.
- **Proof:** `select reminder_enabled, updated_at from satoslim_whatsapp_settings`, then after 10:00 the chats with a
  `reminder_sent_at` and the status ticks of those messages in `whatsapp_inbox_messages`.
- **First used 31 Dec 2026, 05:35 Cairo**, on his word.

### Turn on the Satoslim address page or the reorder reminder ("switch the address page on", "start the reorder reminder")

- **Where:** `/admin/satoslim/whatsapp`, "The address page, the reorder reminder and earlier buyers". All ship switched off, and the
  presses are his: the reminder puts a message on Meta in the company's name and costs money.
- **Before either:** migration `20261231204230_satoslim_address_form_and_reorder_reminder.sql` is on production. It goes
  there BEFORE the merge, on his word, then `node scripts/schema-baseline.mjs --write`.
- **The address page:** its switch, and nothing else. Free, and nothing to publish: the button in the chat opens our own
  page (Meta blocks a form inside the chat on this account, 1 Jan 2027). Switching it off closes the pages already sent.
- **The reorder reminder, in this order:** "Submit the reorder reminder to Meta", wait until its line says "Approved by
  Meta", then its switch. The bot's main switch must be on too. The page shows how many buyers it would message in the
  next 30 days and the cost (0.0644 US dollars each); "Most of these messages in one day" starts at 20.
  - It is an advert: his rule is that the food authority sees every new advert a week before it goes out.
  - A new wording is a new template name in `SATOSLIM_REORDER_TEMPLATE` (`whatsapp/reorder-shape.ts`), submitted again.
- **The message to earlier buyers** (1 Jan 2027): migration `20270102054500_satoslim_earlier_buyers.sql` goes on production BEFORE
  the merge. Then the same order: "Submit the message to earlier buyers to Meta", Meta's approval, its own switch. It shares the
  daily limit with the reminder, which goes first. By code: `{ earlierEnabled: true }`. What went, by kind:
  `select kind, count(*), count(failure) from satoslim_reorder_reminders group by kind`.
- **From the code, on his word for that switch:** `saveSatoslimSettings({ addressFormEnabled: true }, "B-10")` or
  `{ reorderEnabled: true }` or `{ reorderDailyCap: 30 }`, then `writeAuditLog`, as in the recipe above.
- **The page's words and look** are `whatsapp/address-page.ts`: a change ships like any code. `address_form_id` and
  `address_form_name` in the settings table belong to the Meta form that was never published; nothing reads them.
- **Proof:** `select address_form_enabled, reorder_enabled, reorder_daily_cap from satoslim_whatsapp_settings`;
  after a run at :52, `select count(*), count(failure) from satoslim_reorder_reminders where sent_at > now() - interval '1 day'`.
- **A buyer who asked for no more messages** is a row in `satoslim_whatsapp_opt_outs`. Never delete one to send again.

### Give the Easy Orders key the right to write ("tick orders:update", "the WhatsApp choices are not reaching Easy Orders")

- **DONE 8 Dec 2026 (his "automate this"):** the "Orders" key holds `orders:read` + `orders:update` and nothing
  else. The tick is in his Chrome: Easy Orders → Settings → "انتقل إلى" → Public API → the row described "Orders" →
  تعديل → tick **تعديل طلبات** (`orders:update`) → حفظ. The key's ID is hidden behind "toggle id visibility" and the
  edit link carries it: never press that toggle, never read the page's text or print a link. Again only on his word.
- **Proof, with no side effect:** ask Easy Orders to change an order that does not exist (`setOrderStatus` and
  `addOrderNote` on the nil UUID, through `railway run`). Without the scope it answers 403 "permission denied"; with it,
  400 "record not found" (measured both, 8 Dec 2026). Nothing can change: there is no such order.
- **If the key is ever replaced,** the new key needs `orders:read` and `orders:update`, and its ID goes to Railway
  (`EASY_ORDERS_API_KEY`, service `phoenix-people-workforce`, environment `production`) from his clipboard by
  `& ~/.claude/scripts/satoslim-easyorders-key-to-railway.ps1`, never through the chat.
- **EasyConfirm** (another WhatsApp service) is connected to the store by 26 webhooks, "order created" and "order
  status". So every status Phoenix writes reaches it. Only about 2% of orders a month change status, so it looks idle;
  he chose status + note anyway (8 Dec 2026).
- **What it turns on:** `writeSatoslimChatsToEasyOrders` (`src/lib/satoslim-orders/whatsapp/easy-orders-writes.ts`),
  run by the two-minute `/api/cron/satoslim-orders-sync` before its reads, writes each chat's status (confirmed
  only from pending; canceled only from pending or confirmed; never backwards) and private notes: the decision, the
  offer picked ("العميل اختار على واتساب: 3 علب بـ 660 جنيه.") and the change typed. Easy Orders has no call that
  changes an order's boxes or total, so an offer whose boxes differ REPLACES the order (next recipe).
- **Before the tick** it answers 401/403: every chat waits, reads "Waiting for the Easy Orders key" on the chats page
  and in the export's "Sent to Easy Orders" column, and nothing counts towards giving up.
- **Proof after the tick:** the next confirmed chat's `answers.easy_orders` reads `state: "sent"` with its keys in
  `done`; that order reads "confirmed" with a private note in Easy Orders; the export says "Sent".

### The offer replaces the Easy Orders order ("I picked 3 boxes and Easy Orders still says one", "tick orders:create")

- **What it does (owner, 8 Dec 2026, 17:05; his pick "Replace the order"):** when the offer a buyer picks on WhatsApp
  has different boxes from the order, the same two-minute writer creates a NEW Easy Orders order for that buyer with
  the offer's boxes and price (unit price = offer ÷ boxes, the old shipping copied, the buyer's note kept), cancels the
  old order, confirms the new one if the buyer confirmed, and notes each order with the other's number. The order
  number changes; the chats page reads "Sent · replaced by order N". Only an order still pending or confirmed, cash on
  delivery, unpaid and holding SatoSlim alone is replaced (`replacementBlocker`); any other reads "Sent · boxes kept:"
  with the reason, and the note still tells the team.
- **DONE 8 Dec 2026 17:50 (his pick "Tick it in my Chrome"):** the "Orders" key now holds `orders:read`,
  `orders:update` and `orders:create`; delete stays off. The tick: Easy Orders → Settings → "انتقل إلى" → Public API →
  the row described "Orders" → تعديل → tick **انشاء طلبات** (`orders:create`) → حفظ, then wait out the "تراجع" (undo)
  toast. Same care as above: never press "toggle id visibility", never read the page's text or print a link. Again
  only on his word. Without it a create answers 403: each such chat reads "Waiting for the Easy Orders key", is asked
  again every 10 minutes, and every other chat's status and notes still go.
- **Proof, with no side effect:** `createOrder` with an empty body (no products, no buyer) through `railway run`
  (service `phoenix-people-workforce`, environment `production`). Without the scope it answers 403 "permission
  denied"; with it, 400 "validation failed" (full_name, phone, address required), so nothing is made. Measured both,
  8 Dec 2026; the tick took about a minute to reach the API.
- **Safety it keeps:** every create is a new order, so the attempt is saved on the chat BEFORE the create; an answer
  that never came back is looked for in Phoenix's own orders (the number it was sent with, those boxes, placed after)
  for 15 minutes and only then sent again. The old order is cancelled BEFORE the new one is confirmed; if the agency
  moved the old one on first, the new one is cancelled instead. The bot never sends its first message for an order it
  made (`isPhoenixReplacementOrder`, skip reason "replacement"), whatever number it arrives on: the new order carries
  the old order's CURRENT phone, which the agency may have changed since the chat, so the record keeps that number
  (`phone`) and the greeter asks every recent replacement, not only that number's chats (`satoslimReplacementClaims`).
  Before this, on 8 Dec 2026 at 18:06, the buyer of 25486 (the replacement of 25477, whose phone the agency had
  changed) got the first message once on the new number.
- **Proof after the tick:** that chat's `answers.easy_orders.replacement` holds the new order's number with
  `old_canceled: true`; in Easy Orders the old order reads "canceled" and the new one holds the offer's boxes.

### OF-0001's WhatsApp chats page ("show OF-0001 the bot's chats", "who can read the chats")

- **Where:** `/employee-portals/satoslim/chats` (his portal rail: "Satoslim WhatsApp Chats", under Sales Data) and
  `/admin/satoslim/chats` for the Super Admin. Sends nothing: every chat newest first with filters (date, WhatsApp
  status, needs a person, offer picked), and one chat opened as bubbles, both sides.
- **"He replied but it still shows as pending":** he replies from the team's own phone (01050277042), which Phoenix
  cannot see. He presses **Answered** beside the question, or at the top of the open chat; a question the buyer asks
  after that waits again, and **Not answered yet** takes a wrong press back.
- **Seats:** `canViewSatoslimChats(role, hrId)` in `src/lib/satoslim-orders/access.ts` — the Super Admin by role and
  OF-0001 by HR id in `SATOSLIM_CHATS_HR_IDS`. Adding a person is one HR id in that list, in a PR,
  on his word; never by widening the Employee role.
- **What it never shows:** the buyer's phone, full name or address (the first name only), or any message outside that
  order's window (`chatMessageWindow`): a job applicant who also bought Satoslim never shows his job messages.

### Resend the confirmation after Meta refused it ("the buyers never got the confirmation, resend it")

- **When:** chats read `Not delivered: …` (status `failed`) because Meta refused the template for a while, as on
  17–19 Dec 2026 (no payment method). The greeter never greets an order older than 2 hours, so nothing resends on
  its own. Fix the cause first (Billing & payments in Meta Business Suite), and check that a NEW order's confirmation
  reads `delivered` in `whatsapp_inbox_messages` before you send anything.
- **His decision, by multiple choice:** which days. A buyer from 2+ days ago may already have the parcel, and a late
  cancel tap would reach Easy Orders. On 19 Dec he first picked "18–19 Dec only" (77 sent), then, offered a list of
  the 17 Dec orders for the agency, "Resend to them too" (24 sent; a 25th buyer was already greeted on a later
  order). The 7 older one-off refusals (13–16 Dec) were left alone. A number Meta answers "Message Undeliverable"
  on the resend goes to the agency as an order number to call (6 on 19 Dec).
- **How (19 Dec 2026, 101 sent in two runs, 0 refused at once):** a one-off `.ts` run with `scripts/run-ts.mjs` under
  `railway run --service phoenix-people-workforce --environment production --` (only Railway holds
  `WHATSAPP_ACCESS_TOKEN`). It reads those `failed` chats joined to `satoslim_online_orders` for the chosen Cairo
  days, keeps those with no decision, no reply, an order not canceled and no later chat on the same number, and
  prints them on a dry run. With `--apply` it claims each chat back (`failed` → `claimed`, only where still
  `failed`), sends `satoslimTemplateMessage(loadSatoslimSettings(), order)` through `sendWhatsAppPayload` (event
  `SATOSLIM_TEMPLATE_EVENT`), then saves `sent` with `template_sent_at`, exactly as `start.ts` does. The bot, the
  reminder and the Easy Orders writes then work as for any chat; `whatsapp/delivery.ts` marks a new refusal again.
- **Check after:** the template's ticks in `whatsapp_inbox_messages` since the send (19 Dec: 41 of the first 77
  delivered or read within 2 minutes; 6 of the 101 "Message Undeliverable", a number problem rather than payment).

## Employees

### Record a resignation ("mark X as resigned")

- **Run:** `owner-ops.ts record-resignation --hr-id <HR id> --date <last working day, YYYY-MM-DD>`, dry run first, then
  with `--apply`. The last working day decides pay, so it is his: ask when he has not said it, never default it.
- **What it calls:** `resignEmployeeAndOpenVacancy`, the function behind Employee Master's Resign, after that route's
  three permission checks. Someone who is not active is refused.
- **What changes:** resigned, off payroll and off the organogram; the seat is vacant from the next day and its vacancy
  opens; the login closes once the day has passed; the mailbox task opens.
- **What it leaves to him:** the resignation stays **Submitted**. Review, Approve and Complete are his presses on the
  Resignations screen. The "Resignation Submitted" notice is not sent; tell him so.
- **Proof:** the employee and resignation rows re-read. The organogram tile is `buildOrganogramSeatReport({})`
  (`organogramRows`), the Resignation Risk board `getRetentionRiskView({ fresh: true })`. A script cannot clear the
  server's remembered copies, so the live board can name the person for up to two hours more.
- **First run:** 17 Dec 2026, PD-0013, last day 8 December 2026. Her first one, for 24 November, had
  been cancelled the same day, and its vacancy code then blocked entering that date again.

### Move an employee to report to another manager ("move X to report to Y")

- **Run:** `owner-ops.ts change-manager --hr-id <employee's HR id> --manager <new manager's HR id>`, dry run
  first, then the same line with `--apply`. One employee per run. Both are HR ids (`A-3`, `AA`), never names:
  read the names for them first and say the move back to him in names.
- **What it checks first:** the gates of the Employee Master's save (`employees:update`, then
  `assertCanEditEmployeeRecord`), then the checks `upsertEmployee` runs on a manager change, through
  `assertManagerAssignable` (`src/lib/employees/employee-directory.ts`, a wrapper over `ensureManagerIsValid`): the
  manager exists, is active and on the organogram, and is not the employee. A move to the manager the employee
  already has is refused as "nothing to change".
- **What it writes:** `bulkUpdateEmployees([hrId], { managerHrId }, actor)` — a PATCH of `manager_hr_id` (and
  `updated_at`) alone, never `upsertEmployee`, which rewrites the whole row. The actor is the owner, sent as
  `x-phoenix-actor-hr-id` / `-login-id`, so `employee_change_log` names B-10. A script has no signed-in request,
  so without that argument the row would read "unattributed".
- **What it leaves alone:** leave requests (`pending_manager`, `pending_hr`) and excuse requests
  (`pending_manager`) that still hold the OLD manager. They are read before the write and listed, and they stay
  with the manager they were raised under. Tell him what is on that list. The job sends no notice; the
  database's own `employees` triggers run as on any manager change.
- **Proof:** the employee's `manager_hr_id` re-read, and the newest `employee_change_log` row for them: actor,
  `changed_fields`, and `manager_hr_id` old → new. In a dry run the newest row is the one before, since nothing was
  written. After `--apply`, a row that does not show the move under B-10 ends in exit 3: the write happened, so
  read the row and do not re-run.
- **First run:** 14 Dec 2026, the QPPV (A-3) moved from the Toll Manufacturing Manager (AB) to the CEO (AA). That
  move was a one-off script calling the same `bulkUpdateEmployees` with the actor header. This job is that script,
  saved.

### Make an employee part time, one half of the day ("X is part time, PM only")

- **Run:** `owner-ops.ts part-time --hr-id <employee's HR id> --half pm` (or `am`; `full` puts a full-time day
  back), dry run first, then the same line with `--apply`. One employee per run, by HR id: read the name first.
- **What it writes:** `setEmployeeWorkHalf` (`src/lib/employees/employee-directory.ts`) — a PATCH of
  `contract_type` and `work_half` together, never `upsertEmployee`, which rewrites the whole row. `part time` alone
  names no half and is judged as a whole day. It runs the Employee Master save's gates first, and
  `employee_change_log` names B-10. No screen edits `work_half`.
- **What it changes:** the deductions engine (half days and the Field Day Review) stops asking for the half the
  contract excludes. With `pm_only`, every board that holds a rep to 2 morning visits a day stops asking too, and
  reads "Not asked" (17 Dec 2026, `.claude/rules/crm-kpis.md`). Phoenix Ranks leaves the AM call rate out of that
  rep's average from the next nightly rebuild. It changes no pay, payment mode or leave balance.
- **What it leaves alone:** half-day deductions already raised for the half the contract leaves out. They are read
  before the write and listed, and deciding them is the owner's: tell him what is on that list.
- **Proof:** the row re-read, and the newest `employee_change_log` row: B-10, `contract_type` and `work_half`. After
  `--apply`, a row that does not show it is exit 3: the write happened, so read the row and do not re-run.
- **Done for:** AI-0020 (12 Oct 2026), CN-0017 of CNS Giza (17 Dec 2026), both by hand
  before this job was saved. Rule: `docs/half-day-contract-half.md`.

### Correct employees' mobile numbers ("fix the stored numbers", "put back the 0")

- **Not a runner job yet.** Call `setEmployeeMobileNumber({ hrId, mobileNumber }, { actorHrId: "B-10" })`
  (`src/lib/employees/employee-directory.ts`) from a short script run with the runner's own command line above. It
  PATCHes that one column, the same write as a mobile correction approved in Phoenix Support. Never `upsertEmployee`,
  which rewrites the whole row. Compute the new value with `toDialableLocalMobile`
  (`src/lib/reports/organogram-whatsapp.ts`), the repair WhatsApp, the password links and the organogram already use,
  and change only rows whose stored digits are exactly one 10-digit Egyptian mobile (`1[0125]` + 8 digits) and whose
  repair is `0` + those digits. Leave a field with two numbers or a foreign number alone.
- 🔴 **Save the old values first, outside the database.** `employee_change_log` lists `mobile_number` in
  `masked_fields`, so it records that the mobile changed and who changed it, never the number. Write the plan
  (HR ID, from, to) to a file outside the repository before `--apply`, because it is the only copy of the old values.
- Proof read: re-read every planned row and require the new value, then count active rows whose digits still match
  `^1[0125]\d{8}$` (want 0).
- First done 9 Dec 2026 (owner's "Both"): 71 of 127 active employees went from `1xxxxxxxxx` to `01xxxxxxxxx`. All 71
  read back correct, and 71 change-log rows were written under B-10 through the API. The old values are in
  `F:\Phoenix Workforce\data-repair-backups\2026-12-09-employee-mobile-leading-zero-before.json`. Two active rows hold
  some other shape and were left alone.

### Send a new starter their Phoenix login ("send X's login", "send it to the personal email")

The New Hire Accounts page's own send: a username and a temporary password that works for 7 days.
Phoenix does this by itself from 3 days before the start date (`starter-logins`); by hand only when it is wanted sooner.

- **First:** the person is active, has a start date and has never set a password, and the address is the one he chose. Read
  `audit_logs` for `temporary_password_sent` on that login: 🔴 a second send stops the first password.
- **Run:** `sendNewHireAccount(viewer, { loginId, channel }, { actorLoginId: "B-10", origin })` from
  `src/lib/new-hire-accounts/service.ts`, under `railway run`, with `channel` `private_email` or `sato_email`. The laptop's
  `~/.claude/scripts/new-hire-login/send-login.ts` does it: `--dry <login id> <address>` first, then `--send` once.
  🔴 Load `guard.mjs` (`~/.claude/scripts/pv-training-tell`) with `--import`, or the email leaves without its design.
- The script refuses a second recipient, any copy, or an email with no password in it, and never prints the password.
- **Proof:** the audit row, then `email.delivered` for that address in `email_delivery_events`.

## Attendance

### Switch off a leaver's fingerprint ID ("turn off the fingerprint IDs of the leavers")

- **Not a runner job yet.** Call `saveAttendanceDeviceUserMapping` (`src/lib/attendance/device-user-mapping.ts`) with
  `isActive: false` and the same `employeeHrId`, from a short script run with the runner's own command line above.
  That is the whole of the mapping screen's save: `POST /api/attendance/device-user-mappings` checks the
  attendance-setup permission and calls this function, nothing else. Keeping the employee on the row means its history
  still says whose ID it was. Re-read each row (id, device user, employee, still active) and the employee (resigned or
  terminated) just before its save.
- 🔴 **Not while the leaver's last payroll is open.** `getFingerprintAttendanceReport` counts a leaver in a month only
  while the ID is on (`isAttendanceTracked`: `hasDeviceMapping`). The deductions connector
  (`collectFingerprintCandidates`) builds that month's fingerprint deductions from the same report. So a leaver whose
  last working day falls in a payroll window that is not published yet (one-part 22nd to 21st, two-part the calendar
  month), or who still holds an unlocked `deductions_candidates` fingerprint row, keeps the ID on until that run is
  published. Read `automated_payroll_runs.phase` for the month first.
- A resignation does not switch the ID off, and the punch upload never switches it on or off: it only moves
  `last_seen_punch_at` (`app/api/attendance/raw-punches/route.ts`). The cache refresh inside the save only works in
  the web server; outside it, it warns and the portal's ten-minute memory runs out by itself.
- Proof read: `attendance_device_user_map.is_active` for each row.
- First done 6 Dec 2026: five IDs of four people whose last day was 31 Aug went off. The three whose last days were
  31 Oct, 8 Nov and 18 Nov were held: November's payroll was in Part 2, not confirmed, and they held unlocked fingerprint
  deduction rows.

## Payroll

### Put a joiner's salary back to the offer ("why is payroll paying more than the offer")

- **Read first:** the accepted `offers.total_monthly` is ALL IN: base + extra cost of living + fuel. Compare it with
  `employees.net_salary`. Higher by exactly the allowances = the all-in figure was saved as the base.
  `employee_salary_change_log` names who changed it and when, and `hiring_pack_paper_register` shows the paper
  printed beside it.
- **Tell a mistake from a raise:** a mistake makes the new base equal the offer's total. Anything else is a decision; leave it.
- **What it calls:** `getHiringPack(hrId)`, then `saveHiringPackEmployeeFacts(hrId, facts, "B-10")` with every fact from the
  pack sent back as it is, `baseSalary` = offer total − allowances, and `confirmedMonthlyPay` = the offer total (the save
  is refused without it). Run it with `scripts/run-ts.mjs --env`, a dry run first, skipping anyone whose base is not
  the one expected.
- **Proof:** the employee row re-read (base, basic, net, gross), and `getPayrollSalarySourcesByHrId({ month, year })` for the
  month still open.
- **What it leaves to him:** a month already paid on the wrong figure. Say the amount; recovering it is his.
- **First run:** 27 Dec 2026, four joiners, one of them already paid once on the wrong figure.

### Type a deduction on an employee's month ("implement this calculation for her", "deduct X from her November")

- `payroll-deduction --month <YYYY-MM> --employee <HR id> --amount <EGP> --reason "<why>"` — one
  employee's figure on the Automated Payroll run's Part 2 step **"Any more deductions?"**, with its reason.
  It runs `saveStep` (`src/lib/automated-payroll/run-service.ts`), the grid's own Save, as B-10, carrying
  the step's revision and the proposal the step showed — so the run hold, the stale-screen refusal and
  "nothing negative" all run. One employee a run.
- **The amount is her WHOLE figure on that step, not an addition to it.** Work the figure out first and
  show him the arithmetic; the job only types it. The reason is kept beside the figure (October 2026 used
  "Sick Leave" for the same kind of line).
- **Refused, with nothing saved:** the step already shows another figure for her (a Loan or Other
  deduction approved in the Deductions module pre-fills this step, or somebody typed one) — that is his
  decision on the screen, never an overwrite; no run for the month; the run is not in Part 2; her row is
  read-only or she is not on the step.
- **What it changes:** her draft row (`manual_other_deductions`, `manual_reason`), the step back to
  "to confirm", one `step_saved` audit line and the cell history naming him. **It confirms nothing,
  publishes nothing and tells nobody** — Part 2 is still his to walk through and confirm.
- 🔴 **A figure typed here is "saved by a person", so the Deductions module stops feeding that cell for
  her** (`saved-figures.ts`, `deduction-resync.ts`): a Loan or Other deduction he approves for her later
  in the same month will NOT add itself. Tell him so when he approves one, and re-type the total.
- **What it does not cover:** an unpaid-leave or insufficient-balance line (that is the Deductions
  module's candidate and the Vacation step), CRM, fingerprint, and anything in Part 1.
- Proof read (the run prints it): the step's row, the cell history lines, and the month as it assembles —
  salary = Part 1 + Part 2, with other and total deductions. Dry-run first: the list must show exactly
  one `automated_payroll_draft_rows` row, hers.
- First done 9 Dec 2026, 02:56 Cairo, on his "implement this calculation for her": a Medical Rep's
  sick leave of 1–15 Nov, 15 days at 25% of base ÷ 30. The month went from the full net to the net less
  that figure, all of it off Part 2 (Part 1 was already confirmed). Two Pending insufficient-balance
  candidates on the same month were not his request and were left as they were.

## Deductions

### Take back a day deducted by hand ("remove the deduction i put")

- `remove-pushed-day --employee <HR id[,HR id…]> --date <YYYY-MM-DD>` — the day that was deducted, not
  the day it was pushed. It runs `removeDayReviewDeduction` (`src/lib/daily-deductions/day-review-service.ts`)
  once per person. No screen offers this: the Deductions screen can only set a row to "Do Not Take Action".
- 🔴 **"Do Not Take Action" is not removed.** It stops the charge and leaves the row on the Deductions
  screen and on the employee's own Deductions page as "cleared", with his comment. If he cleared them
  himself and then says "remove", this job is what he means.
- It **retires** the row (`superseded_at`, a `deductions_audit` line, an audit-log line) and deletes
  nothing; the day can be pushed again afterwards.
- It only ever touches the person's hand-pushed row of that day (`source_system = 'daily_day_review'`,
  key `day-review:<HR id>:<day>`) — a fingerprint, CRM or typed deduction on the same day is not its job.
- **Refused**, with nothing changed for that person: Approved for Payroll, already pushed to the employee
  from the Deductions screen (an active publication line), or locked in a published month. Undo that on
  the Deductions screen first — money is decided there. The others in the same run still go, and the run
  exits 1 naming who was refused.
- **It tells nobody.** A day pushed from 8 Dec 2026 on already sent the employee and the managers an
  "under review" notice; tell the owner that notice now points at nothing, and send nothing more unless
  he says so.
- Proof read (the run prints it): live `deductions_candidates` rows of `daily_day_review` for those
  people and that day — 0 when everything went.
- First done 8 Dec 2026, 23:00 Cairo: half a day of 7 Nov 2026 pushed to six Medical Reps of one District
  Manager, each already set to "Do Not Take Action". Six retired, 0 left live. Seven older hand-pushed
  days (23–24 Nov) were not his request and were left as they were.

## Sales imports

### Load a distributor's month through the Source Normalizer ("load EPDA's November file")

- **What it calls:** the two routes the Normalizer screen takes, in order. First comes Auto-map
  (`app/api/sales/normalizer/mappings/auto-map/route.ts`), then Import (`app/api/sales/normalizer/import/route.ts`).
  1. `recognizeWorkbookFiles(code, [file], {})` (`src/lib/sales/normalizer/multi-file.ts`) splits a book
     into parts. EPDA's one-sheet book `EP-ALL` comes back as two parts: `EP-BK` (bulk) and `EP-PHS` (pharmacies).
  2. Auto-map runs once for each part, because mappings are keyed per book:
     - `distinctUnknowns(part.result.exceptions, rec.products).customers` gives the unknowns, as `{raw, rawName, rawAddress, rawTerritory}`.
     - `suggestCustomerBricks(unknowns, {ai: hasAiKey()})` makes the suggestions.
     - `partitionAutoApply(suggestions, autoAcceptMin())` decides which are accepted.
     - `saveMappings(accepted, {backfill: true, mappedBy: "B-10", source: "auto"})` saves them.
     - `writeAuditLog` writes one line, and `writeMappingAudit` writes one for each accepted mapping.
  3. Run the recognizer again, then call `persistNormalizedBatch({distributorCode: part.distributorCode, …,
     fileSha256: uploadFingerprint(digestsOfNamedFiles(...), uploadPartQualifier(part, parts))})` for each
     part that has coded rows. Rows still in exceptions are left out, exactly as on the screen. EPDA's bonus
     deduction and the locked-month refusal run inside it (`import-store-rules.ts`).
- **Before:** read `source_of_sales_import_batches` for that book and month, to see whether a batch is
  already there; a second one is refused. Read `monthly_closing_locks` too: a locked month refuses the import.
- **Proof:** `source_of_sales_import_batches` holds the new batch for each book and month, with its row count,
  `total_qty` and `total_value`. The parked pharmacy codes are the ones still to map, by hand on the Mapping screen.
- First done 2 Dec 2026, for EPDA's November demo book ("Sato Sales Report.xlsx", the `EP-ALL` one-sheet template):
  - Auto-map saved 35 pharmacy codes (3 Bulk, 32 Pharmacies) and parked 12 below its 95 gate.
  - Bulk: 58 rows, 58,543 units, EGP 11,925,705. Pharmacies: 834 rows, 2,945 units, EGP 617,983.
  - 17 Pharmacies rows were left out under the 12 parked codes.

### Load El Qema's month from his lists ("this is the qema sales for november")

- **When:** he sends El Qema's month as printed lists or photos (one list per product per warehouse),
  not as their Excel export.
- **What it calls:**
  1. Type every line into JSON as `[invoice, date, name, qty, discount]`, one list per sheet. Check that each
     list adds up to the total printed at its foot before going on.
  2. Build a workbook in El Qema's own layout: `رقم الفاتورة, التاريخ, ACCOUNT_ID, الاسم, رقم الصنف, الصنف,
     الكمية, السعر, خصم 1, الاجمالى, المخزن`. Fill ACCOUNT_ID only where his own customer sheet already ties
     a name to one; with no ACCOUNT_ID the profile keys the customer on the name (`customerKeyNameFallback`).
     `الصنف` must be the product text El Qema prints, for example `لاكتو لبن 1 ادفانس*** باكو 12 س330ج`.
  3. Run `recognizeWorkbookFiles("QM", [file], {})` read-only. Every row left in exceptions should be a
     customer without a brick.
  4. Map each customer from the town in its name, and use the brick other distributors already file that
     customer under. Save them with `saveMappings([{type: "customer", raw, code: brick, distributorCode: "QM",
     confidence: 95, name}], {source, mappedBy: "B-10", onExistingCustomer: "learn", backfill: true})`.
  5. If a name carries no town, ask him. His answer on 6 Dec 2026 was "distrbute them flat": add the name to
     `QEMA_NO_TOWN_FLAT_CUSTOMER_NAMES` in `src/lib/sales/store-sales-city-split.ts` and map it to the
     placeholder brick B205-4 (Nasr City). The flat band then takes it out of Nasr City.
  6. Import from a checkout that already holds the code change: recognize again, then call
     `persistNormalizedBatch({distributorCode: "QM", distributorName: "El Qema", fileName, period, result,
     uploadedBy: "B-10", fileSha256})`, as `app/api/sales/normalizer/import/route.ts` does.
- **Before:** read `source_of_sales_import_batches` for QM and that month (a second batch is refused), and
  `monthly_sales_period_lock` (a locked month refuses the import).
- **Proof:** the new batch's row count, `total_qty` and `total_value`. `total_value` is packs × 270, because
  El Qema's value is recomputed from the product price and the sheet's own value is never read.
- First done 6 Dec 2026, for November 2026:
  - His four lists were the wholesale warehouse (two PDFs) and, for the first time, the main warehouse
    (two photos).
  - 99 rows, 1,391 packs (Lacto Advanced 1: 913, Lacto Advanced 2: 478).
  - 36 town-named customers were mapped from their names. 9 no-town customers went flat.

### Map the customers on the Unmapped list ("map the unmapped customers", "map the 46 real ones")

- **What it calls:** `saveMappings(entries, {source, mappedBy: "B-10", backfill: true})`
  (`src/lib/sales/normalizer/mapping.ts`), the save the Mapping screen makes, then
  `writeMappingAuditBatch` (`src/lib/sales/mapping-audit.ts`) with one `customer_map` row per customer.
  Each entry is `{type: "customer", raw: <the code exactly as the sales rows carry it>, code: <brick>,
  distributorCode, confidence, name, address}`. Leave `onExistingCustomer` at its default, so an owner
  ruling (confidence 100) is never overwritten.
- **Before:**
  1. Read the list itself: `select * from public.sos_unmapped_customers()` (service role only).
  2. Read `monthly_closing_locks`. A locked month never moves: the backfill skips frozen batches.
  3. Take each brick from evidence, strongest first: a village or town the address names; then the
     distributor's own district, inside the area the rows already carry; then the same code on a sister
     feed. Ask him about a customer whose address and district name different areas, and about a
     district with several bricks and no town in the address. Never guess those.
  4. Save the rows as they stood before the write, so the audit can carry them.
- **Proof:**
  - Each `source_of_sales_customer_map` row reads back active, on its brick.
  - The audit rows are written.
  - The list is shorter by exactly the number saved.
- First done 12 Dec 2026:
  - The list read 444 customers, but 380 of them were not real. The list compared codes as text:
    an Overseas code like 0001586512 is saved as 1586512, and a switched-off EPDA copy is active under
    EPDA-Pharmacies. Migration `20261212065126` fixed the list, which then read 64.
  - 38 were mapped: 21 from the address (confidence 90), 13 from the district (85 or 80), and 4 switched-off
    copies back onto the brick their sister feed holds (80). That left 26.
  - Every past sales row of the 38 was already in the mapped area, so no area's figures moved.

### Give an EGD Branch pharmacy its own brick ("give them bricks")

- **What it calls:** `upsertTerritoryAlias({actorLoginId: "B-10", raw: <the pharmacy's name exactly as the file writes it>,
  brickId})` (`src/lib/sales/normalizer/mapping.ts`), once per pharmacy: the Mapping Database's own save. It replaces an
  earlier brick for the same name and writes the audit. Never the branch's `source_of_sales_customer_map` row.
- **Before:**
  1. List the pharmacies with no brick: distinct `raw_row->>'FROM_COMPANY_ENTITY_NAME'` on `EG-BR` rows with no active
     brick alias of that name.
  2. Look up `raw_row->>'FROM_COMPANY_ENTITY_CODE'` as a customer code in `source_of_sales_customer_map` (`EG-BR`, then
     `EG`). His own rulings are there at confidence 100 and come first. Compare the names already placed the same way: an
     alias can go against his ruling, as الحلمية did.
  3. Show him the brick for each and wait for his yes. Copy the existing alias rows first.
- **Proof:** `resolveBrick` on fresh `loadCrosswalks()` gives the same brick, source `territory`, under two different branches.
- The same call also sets the pharmacy in EGD's own list when that list has it, and answers with what it matched
  (`egdLists`; `src/lib/sales/normalizer/egd-lists-match.ts`). Saving it in EGD's own list does the reverse.
- It works from the next file on. A published month does not move.
- First done 24 Dec 2026: 16 pharmacies. Backup and script in `F:/PHX backup/egd-branch-pharmacy-bricks-20261224`.

### Move customers to another town as final ("move the 47 customers from Minya city to Mallawi as final")

- **What it calls**, in this order:
  1. `addCustomerMapRow({..., brickId: <the new town>, ruling: {before, source: "owner-ruling-<town>-<date>"}})`
     (`src/lib/sales/normalizer/customer-map.ts`), once per record. The ruling stamps confidence 100, so no
     monthly file moves the customer back, and it writes the mapping history with what the record held before.
  2. `healAddressCorrectionHistory(supabase, corrections)` in the same file. Each correction is
     `{address, brickId, customerCode, distributorCode, previousBrickId, source: "address"}`. The customer's
     earlier sales follow it, as he ruled on 13 Oct 2026 ("fix and heal historical and future"). A file that
     touches a locked closing stays whole, and the 20-minute clock rebuilds the totals of the others.
     `backfill: true` is not enough: it only fills a sales row that has no brick.
- **Before:**
  1. 🔴 **Take every Ibn Sina copy of the customer.** `IS`, `IS-S` and `IS-L` carry the same codes, and his
     rule is that the copies sit in the same brick. An `IS-S` or `IS-L` record often has no name and no
     address, so a search by address misses it. Read it by its code, and prove it is the same shop from the
     name and address on its sales rows.
  2. A record at confidence 100 is an earlier ruling of his. Never move it without asking him about it by name.
  3. Read `monthly_closing_locks`.
  4. Save the records, their sales rows and the area totals of every file they touch.
- **Proof:**
  - Every record reads back active, on the new brick, at confidence 100, with its name and address unchanged.
  - Its sales rows in open files carry the new brick; the rows in locked files did not change.
  - `source_of_sales_brick_move_files` shows every touched file refreshed, and the totals per file, line and
    area equal the ones saved before. A move inside one area changes no area's figures.
- First done 15 Dec 2026:
  - 48 records of 47 customers moved, with 71 earlier sales rows in 12 open files; 45 rows in locked files stayed.
  - 12 of the 47 had 18 more records on the sister feeds. 17 moved with them. The last was already final
    from his own sheet of 13 Sep 2026, so it was put to him, and he chose to move it too.

## Films

### Make a narrated film of Phoenix ("make the Phoenix at a glance film in Egyptian Arabic")

- **Run:** write the script to a JSON file, then `owner-ops.ts make-film --body <film.json>` (a dry run: every page
  address is checked and nothing is ordered), then the same line with `--apply`. Follow it with
  `owner-ops.ts film-file`, and save it with `owner-ops.ts film-file --out <file.mp4>`.
- **What it calls:** `makeFilmTool` and `filmStatusTool` (`src/lib/chatgpt-connector/tools/films.ts`), the tools ChatGPT
  uses. One row goes into `connector_film_jobs`; the **worker** service films it as the owner and stores the MP4 for 7 days.
- **Script:** `{ "title", "language": "ar", "tone", "scenes": [{ "kind": "title"|"page", "heading", "narration", "path" }] }`
  (`films/script.ts`). Sentences of about 55 characters, so a caption stays on one line.
- 🔴 **Read the worker's deployment first:** a film dies with the process, so never order one while the worker is
  `DEPLOYING` (`railway deployment list --service phoenix-workforce-worker --environment production --json`).
- **Scout the pages first:** the same pages with no narration, six seconds each, show what masking leaves on screen.
- **Proof:** look at frames of every page scene and listen to the sound before he gets it. The masking does not reach
  text inside pictures.

## Database

### Read what the index advisor suggests ("which index would help", "index advice")

pg_cron job `phoenix-index-advice` asks `index_advisor` about production's slowest plain reads (3+ calls, 20 ms+ a
call) four times a day, at 33 minutes past 00, 06, 12 and 18 Cairo in winter (an hour later in summer), and keeps the
answer in `public.pg_index_advice`. Read the newest capture:

```bash
node scripts/index-advice.mjs
```

It prints the suggestions that cut the planned cost by 20% or more first, then the minor ones, then the reads the
advisor could not plan. A suggestion production already has in another form (an existing index that starts
with the same columns) is listed as "already there", never offered. It is read-only. A suggestion worth building ships as a migration (skill `new-migration`),
never by hand. Function calls are not in it: production tracks top-level statements only, so their inside is
invisible to the advisor.

🔴 **Never run the capture yourself through the API, the pooler's port 6543 or the Supabase MCP.** The advisor runs
`deallocate all`, which breaks the connection it is on for whoever uses it next (15 Dec 2026: a sign-in check on
production failed that way), and `service_role` cannot run it any more. To capture now instead of waiting, let pg_cron
do it: move the job a few minutes ahead (pg_cron reads UTC), and put the schedule back once the run has started.

```sql
select cron.alter_job((select jobid from cron.job where jobname = 'phoenix-index-advice'), schedule := '<minute> <hour> * * *');
-- after it has run:
select cron.alter_job((select jobid from cron.job where jobname = 'phoenix-index-advice'), schedule := '33 4,10,16,22 * * *');
select d.status, d.return_message, d.start_time, d.end_time
  from cron.job_run_details d join cron.job j using (jobid)
 where j.jobname = 'phoenix-index-advice' order by d.start_time desc limit 3;
```

A failed run says why in `return_message` there. It also leaves no success in `job_heartbeats`, so the scheduled-jobs
board shows `phoenix-index-advice` as stranded two hours after the run it missed.

### Read who changed the schema or a permission ("who changed this table", "audit log")

`pgaudit` writes an `AUDIT:` line to the database log for every schema change (DDL) and every grant or role
change made by the `postgres` role, which every migration uses. Reads and row writes are not logged. Read it with
the Supabase MCP `query_logs` on production (`ozucdzovmcqvepbozvqf`), a window of 24 hours or less (one call per
day for a longer range):

```sql
select timestamp, event_message from logs
where source = 'postgres_logs' and position(event_message, 'AUDIT:') > 0
order by timestamp desc limit 100
```

The Management API's old `analytics/endpoints/logs.all` answers 410; the MCP is the route.

### Free the database's memory by hand ("the database is freezing", "memory is low")

The worker does this by itself on the first reading under 400 MB (`docs/observability.md`, "When memory runs low").
By hand, on production's project ref, it changes no data and no setting:

```sql
select public.refresh_rest_connections();
```

Read the result a minute or two later in the worker's `db_host` lines (`memAvailableMb`). If it stays low, the
memory is not in the API's connections: look at `pg_stat_activity` for a long query before anything else.

### Did a connection refresh fire in that minute? ("was it the refresh", a burst of timeouts across many screens)

Every refresh, the worker's and one by hand, leaves a row (since 18 Dec 2026). Read it on production beside the
burst in `app_error_events`:

```sql
select refreshed_at at time zone 'Africa/Cairo' as cairo, source, mem_available_mb, swap_used_mb
from public.db_connection_refreshes
order by refreshed_at desc limit 50;
```

No row within a minute of the burst rules the refresh out. A failed refresh writes no row; it is only in the
worker's `db_host_refresh_failed` log line.

## Deploys

### Ship a pull request while GitHub Actions is down ("ship 989 through the standby")

Not a job of the runner above: it is its own script, and it needs no database. Account, gates and the
one-time setup: `docs/deployment.md`, "The standby route".

```bash
node scripts/outage-standby.mjs status          # is Actions really down, and is the standby set up
node scripts/outage-standby.mjs test <pr>       # GitLab runs lint, the typecheck, the contract checks and the suite
node scripts/outage-standby.mjs ship <pr>       # only on his own words; add --worker when the worker's jobs changed
```

- Apply the PR's migrations first, as before any merge: `ship` refuses until production holds them.
- `ship` ends with "LIVE at … Cairo" only after `/api/healthz` reports the uploaded commit.
- 🔴 The moment GitHub is back, merge that PR the normal way, before any other merge: until then the next
  normal deploy of `main` removes the change. If its checks never started (`startup_failure`), push an
  empty commit to start them.

### Check a payroll Excel a second time ("check the December payroll file", "is the payroll sheet right?")

Not a job of the runner above: it reads one Excel file, writes nothing and opens no connection.

- **What it does:** recalculates every formula with an engine that has nothing to do with Phoenix (`formulas`, free) and
  lists each cell that does not come back to the figure saved beside it. About a minute a month.
- **Get the file:** Payroll, "Ready payroll" (the live month, or a saved month from its own page).
- **Run it** from a throwaway Python folder, never the repo's:
  `python -m venv <folder>`, `<folder>/Scripts/python -m pip install formulas openpyxl`, then
  `<folder>/Scripts/python scripts/check-payroll-workbook.py <file.xlsx>`. Exit 0 every formula agrees, 1 a cell differs,
  2 not checked in full (never a pass). `--show` prints the amounts: they are salaries, so not in a shared place.
- 🔴 **A difference is reported to him, never corrected in the file.** The saved month is the truth; the formula is the suspect.
- First done 26 Dec 2026: December live, 1,158 of 1,158 agree. The saved October and November files did not (85 cells in
  November), so a saved month now holds figures, not formulas.

## Web addresses that look like ours

### Who registered an address like satopharma.com ("check the lookalikes", "is this address ours")

- **What is known:** table `lookalike_domains` on production: the address, the day it was registered, whether it can receive
  email (`mail_since`) and when he was told. Ten existed on 26 December 2026.
- **Ask now, writing and telling nothing:** `checkLookalikeDomains({ dryRun: true })` (`src/lib/security/lookalike-watch.ts`)
  in a one-off `.ts` run with `node scripts/run-ts.mjs --env`, about ten seconds. It runs by itself every Sunday, 09:29 Cairo.
- **Did any of our email go to one:** `recipients` in `email_delivery_events` and `recipient_address` in
  `notification_deliveries`. On 26 December 2026: none, to any of the ten.
- **Never call an address a fraud, and never write to its owner.** Nobody can see who owns most of them.
- **The job is red (`phoenix-lookalike-domains`):** the name services did not answer, or could not even find satopharma.com,
  or the registry did not say when it runs out. Run it again; nothing was lost. One more spelling to watch goes in
  `src/lib/security/lookalike-domains.ts`.

### When does satopharma.com run out ("when does the domain expire", "did we renew the address")

- **Ask now, writing and telling nothing:** `checkCompanyAddress({ dryRun: true })` (`src/lib/security/company-address.ts`) in a
  one-off `.ts` run. On 31 December 2026 the registry gave 26 August 2027, through Tucows Domains Inc., and had last changed
  the name on 28 July 2026.
- **He is told** on the bell, Telegram and the phone, never by email, every Sunday from 28 days before the end, or once the
  registry has switched the name off. Renewing it is his: the account is with the company it was bought through, and
  Claude neither signs in there nor pays.

## Monthly closing

### Make the closing film of a month ("make the December film", "build the monthly closing film")

Not a job of the runner above: it is its own script. It reads production and writes one MP4 per line that published the
month, in `Videos\Closing films`. It sends nothing. What it may say, and the spare laptop's set-up: `docs/closing-film.md`.

```bash
node --env-file=.env.local --experimental-strip-types --experimental-specifier-resolution=node \
  --import ./tests/register-alias-loader.mjs scripts/closing-film.ts --period=2026-12
```

- Look at every film before he sees it, and send the MP4s to him with `SendUserFile`. Sending one to anyone else is his.
- "not made" names its reason: the month is not published, or the closing no longer reads its published figure.

## Production Planner

### Enter or change how much of a material a product uses ("10000 strips need 5 kg", "زود استهلاك الألومنيوم")

Not a job of the runner above: a one-off `.ts` run with `node scripts/run-ts.mjs --env`, building B-10's access as
`liveAccessContext` in `scripts/owner-ops.ts` does.

- **What it calls:** `saveMaterialAndComposition(access, body)` in `src/lib/production-planning/service.ts`, the Settings
  tab's own save. It closes the line in force and opens a new one from today; never an update by hand.
- **Body:** `{ productId, materialId, basis, qtyPerBasis, supplier, overagePct: null, compositionNotes }`. `qtyPerBasis` is a
  string in the BASE unit (grams, not kilograms): 5 kg per 10,000 strips is `basis: "per_strip"`, `qtyPerBasis: "0.5"`.
  `overagePct: null` keeps the module's own 3% loss; both EGPI Royafloxacins take `"0"` until a batch is produced. Never send an `active` key.
- The same medicine at two factories is two products (`ROYAFLOXACIN`, `ROYAFLOXACIN_EGPI`): take the factory he names.
- **Proof:** `computePlan` on fresh `loadProductionPlanningData` for one batch: the material's `rawNeeded` and `needed`.

## Training

### Put a named person on the pharmacovigilance training ("make X go through the PV video")

For somebody who joined before 1 January 2027; whoever joins later is put on it by Phoenix itself.

- **Who:** find the HR ID on production and read the full Arabic name. A surname that does not match is asked, never guessed.
- **The row:** insert `course_key 'pv-introduction'`, `hr_id`, `starts_on` today, `due_on` one month on less a day, into
  `training_enrolments`, `on conflict (course_key, hr_id) do nothing`. It sends nothing by itself. The course opens at once
  and the menu row follows within five minutes.
- **The first notice is his word**, because it copies the managers: ask, then `sendTrainingNotice` with `hr`, `managers` and
  `qppv: true` copies him, Talent Acquisition, the QPPV and the managers. The laptop's `~/.claude/scripts/pv-training-tell`
  holds the script (`--dry` first). 🔴 `run-ts.mjs` alone sends an email without its design: load `guard.mjs` with `--import`,
  under `railway run`; it uses the real email layout and stops a bare one.
- **Proof:** `loadMyCourse` as the person (`preview` false, the three videos answer), then `email_delivery_events`.
- The weekly reminders follow by themselves from 1 January 2027; a person named earlier gets the first a week after the row.

### Add a signed pharmacovigilance training sheet ("add this sheet to the QPPV's evidence")

A sheet carries names and signatures, so nothing of it is a file in this repository, which is public.

- **The scan:** cut the page as a JPEG, up to 5 MB, named with the next page number (`sheet-33.jpg`), and upload it to the
  private production bucket `pv-training-evidence` with `upsert: false`.
- **The names:** download `attendees.json` from the same bucket and keep a copy. Add the page number with one
  `{ name, title, hrId }` per signature: the name as the sheet prints it, the HR ID read from production, `null` when it
  matches nobody. A crossed-out row did not attend. Upload it back with `upsert: true`.
- **The session:** add it to `PV_TRAINING_SESSIONS` in `src/lib/pv-training/training-sheets.ts` (serial, day, time, title,
  place, pages) and ship it. 🔴 The names go up BEFORE the merge: a page with no names on file stops the whole list by design.
- **The badges:** `scripts/issue-pv-training-badges.ts` under `railway run`, a dry run first; one already issued is never repeated.
- **Proof:** `loadPvTrainingSheets()` counts the new page, and its scan reads back.
