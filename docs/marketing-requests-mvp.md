# Marketing Requests MVP

## Goal

Build a minimal, reliable request system for field marketing activities with validated customers, validated pharmacy/distributor codes, configurable approvals, and ROI tracking.

The first release should prioritize correct data capture and workflow integrity over dashboards.

## Confirmed Business Rules

- Requests start from a Medical Rep.
- Customer type is a configurable dropdown. Initial values: Doctor, Hospital, Clinic, Account, Other.
- Customer type is a classification field only for MVP; ROI math does not change by type.
- Location capture is evidence and address source, not a distance eligibility rule.
- Photo evidence with timestamp is required for customer/pharmacy validation.
- SFE performs human validation after system evidence checks.
- Pharmacy distributor codes must match known distributor-code reference data before they can be used for sales tracking.
- ROI threshold: estimated cost should be at most 10% of expected ROI.
- Required ROI value = estimated cost * 10.
- Expected ROI value = sum(request product quantity * product factory price).
- Product share is value-based, not unit-based.
- Finance can decide whether an invoice is required and set the invoice deadline.
- Dashboards and actual ROI analytics come after the database and workflow are stable.

## Existing Assets To Reuse

- `employees`, `lines`, `areas`, and `manager_hr_id` already exist.
- Existing auth has role and sales scope handling.
- Existing outstation module has browser GPS capture patterns.
- Existing storage patterns can be reused for timestamped evidence photos.
- Existing sales import model can inform future actual ROI tracking.

## Uploaded Workbook Findings

### `Phoenix Pharmacy Database.xlsx`

- Rows: 20,102.
- Columns: Pharmacy Code, Pharmacy Address, Region, Area, Distrbutor.
- Unique distributors: 11.
- There are duplicate `(distributor, pharmacy_code)` pairs, so importer must not assume strict uniqueness without review.
- This file is good as a validation source, not as the final clean pharmacy master.

### `phoenix products.xlsx`

- Products sheet has product, factory price, family, source, and line.
- Distributor sheet is only a distributor list; product data is sufficient for initial ROI calculations.

### Legacy request / outcome files

- Useful as process references only.
- Do not reuse formulas directly because the outcome workbook contains broken formula values.

## Proposed Tables

### Control Tables

- `marketing_request_types`
  - Editable request type list.
  - Initial values: Special request, Hospital Group Meeting, Deal, RTD, Conference, Other.

- `marketing_workflow_steps`
  - Configurable ordered approval steps.
  - Suggested default:
    1. Direct Manager / NSM
    2. SFE Validation
    3. Marketing Review
    4. Finance Review
    5. GM / CEO Final Approval

- `marketing_distributors`
  - Internal distributor master.
  - Stores distributor code, display name, normalized name, active flag.

- `marketing_products`
  - Internal product master.
  - Stores product code, product name, factory price, family, source, line, active flag.

### Master Data Tables

- `marketing_customers`
  - One row per validated customer/account/HCP place.
  - Stores generated customer code, type, name, area/line ownership, captured address/location, evidence status, validation status.

- `marketing_customer_contacts`
  - Optional doctors/contacts under a customer/account.
  - Keeps the MVP flexible for hospital/clinic/account structures.

- `marketing_pharmacies`
  - User-built pharmacy master.
  - Stores generated pharmacy code, name, captured address/location, area/line ownership, evidence status, validation status.

- `marketing_pharmacy_distributor_codes`
  - Links each internal pharmacy to one or more distributor pharmacy codes.
  - Stores distributor id, distributor pharmacy code, reference match status, reference row metadata.

- `marketing_pharmacy_code_references`
  - Imported validation source from `Phoenix Pharmacy Database.xlsx`.
  - Stores distributor, raw pharmacy code, raw address, region, area, source file, source row.

### Request Tables

- `marketing_requests`
  - Main request header.
  - Stores requester HR ID, manager HR ID, line/area, customer, request type, request/pay dates, duration months, estimated cost, required ROI, expected ROI, ROI coverage ratio, status.

- `marketing_request_products`
  - Products and forecast quantities for each request.
  - Stores product, quantity, factory price snapshot, expected value, value share.

- `marketing_request_pharmacies`
  - Pharmacies/distributor codes selected for ROI tracking on a request.
  - Stores pharmacy id, distributor code link id, tracking status.

- `marketing_request_approval_steps`
  - Runtime approval state generated from `marketing_workflow_steps`.
  - Stores assigned role/HR ID, sequence, status, decision actor, decision date, notes.

- `marketing_request_finance_requirements`
  - Finance invoice/receipt obligation.
  - Stores invoice required flag, deadline date, cleared flag, cleared date, hold status.

- `marketing_evidence_files`
  - Location/photo evidence metadata for customers and pharmacies.
  - Stores entity type, entity id, storage path, captured timestamp, GPS coordinates, accuracy, uploader HR ID.

### Future Tracking Tables

- `marketing_request_actual_sales`
  - Future table for monthly actual distributor sales by request/pharmacy/product.
  - Should link to imported distributor sales rows when the sales tracking phase starts.

## MVP Status Flow

- Draft
- Pending Validation
- Pending Approval
- Returned
- Rejected
- Approved
- Active
- ROI Tracking
- Closed
- Finance Hold

## Implementation Phases

1. Migration and seed tables.
2. Product/distributor/reference importer.
3. ROI calculation library and tests.
4. Server-side marketing request service and API routes.
5. Evidence capture support.
6. Minimal request creation UI.
7. Approval queue and workflow control UI.
8. Finance invoice requirement support.
9. Actual sales tracking integration.

## Prompt 2 Scope

Create the first database migration and TypeScript domain types for the MVP tables above.

Prompt 2 should not build the UI yet. It should include indexes, check constraints, RLS enabled, and enough seed data for request types and default workflow steps.

## Customer Validation picks the doctor from a Phoenix CRM list (2026-10-23)

The owner's words: "the district manager or the manager is no more able to add in the customer validation free type doctor name … he will choose the area … then cascading will appear the doctors in this area for the rep in his team", and "the area he will put by his hand, it will not replace the area of the GPS". On a doctor missing from the list: "allow typing, but flag, clearly flag in all approval steps."

- **Who sees which areas.** A Medical Rep picks from his own list, area fixed. A District, Regional or National Sales Manager chooses among the territories at and below him in the organogram (`territoriesInScope`). Product, Group Product, Marketing and SFE Managers, the CEO and the Super Admin choose any area in the company. Rules: `src/lib/marketing-requests/crm-doctor-pick.ts`; reads: `crm-doctor-pick-service.ts`; route: `GET /api/marketing-requests/crm-doctors`.
- **What the list holds.** One area can hold several rep seats (different lines share it), so choosing an area reads every rep list of that area. Only AM/PM doctors, status active or pending, never a test row; the pick never writes to Phoenix CRM.
- **The server decides the name.** `resolveCrmDoctorPick` re-reads the chosen doctor inside the viewer's reach and takes the name from the CRM row; the same doctor picked twice in one save is refused.
- **The area stays separate.** The chosen area is stored in `marketing_customers.chosen_area_seat_id` / `chosen_area_name`. `area_id` still comes from the owner and the GPS `extracted_area_name` is never overwritten.
- **The flag.** "Not on the list" opens a typed name, saved with `crm_list_status = 'not_on_list'` and shown by `NotOnCrmListFlag` on the inbox card, the approval window and the decision page. A save with nothing picked (an offline replay) is saved and flagged, never refused. NULL means a customer from before the rule and is not flagged.
- **One box, pick or type (2026-10-26).** The owner's words: "choose customer from rep list or free type outside of his list". The doctor field is a type-to-search box over the chosen area's list. A name typed that matches no row gets a top row, `Use "name" — not on the list`; pressing Enter takes the first listed match, so the typed row is clicked, or Enter when nothing matches. The name then travels behind `TYPED_CRM_DOCTOR_PREFIX` (`crm-doctor-pick.ts`), becomes `notOnCrmList: true` with the typed name, and is flagged exactly like "Not on the list". The server path is unchanged. The box is `SearchableSelect`'s opt-in `freeTextValue` prop; no other select changed.
- **The box finds a name however it was spelled (2026-12-15).** أشرف إدهام is stored with three spaces, so typing him normally found nobody and the box offered to add him as "not on the list". Both sides are now compared in one spelling (`src/lib/text/option-search.ts`, over `foldArabic`): runs of spaces, أ إ آ with ا, ؤ with و, ئ with ي, a lone ء, ى with ي, ة with ه, tatweel and harakat. Read on production that day: 1,195 of 15,381 active and pending clinic doctors carry a run of spaces and 1,065 a hamza alef; none was found when typed plainly, all are now, and no search finds less than before. The rule sits in the shared dropdown, so every dropdown gained it. `typedCrmDoctorOffer` offers no typed row when the chosen area's list already holds that name; a second doctor of the same name still goes in through "Not on the list — type the name". Pinned by `tests/option-search.test.ts`.
- **Desk mode copies the picked place (2026-11-23).** The owner's words: "if I choose the customer, his location is as if I copy and paste it … and if the pharmacy is also validated, do the same". When the Super Admin validates on behalf of an employee (desk mode, map search, no live photo), picking a doctor copies his Phoenix CRM place into the customer location, and a new "Copy from the rep's CRM pharmacies" box above Pharmacy Name fills the name and copies that shop's place. The copied point then goes through the same lookup a live capture uses, so its area, governorate and stamp block read exactly like a map pick. Which place (`crmCopiedPlace` in `crm-doctor-pick.ts`): a doctor only once validated (status `active`), his newest live place; a pharmacy its newest live place, else the pin the rep dropped at the shop, validated or not yet. He chose "Place, else rep's pin" because only three Phoenix CRM pharmacies were validated that day while 337 waiting ones carried a pin. A pick with nothing to copy clears only a location an earlier pick copied, never one he searched himself. 🔴 **Never in field mode**: there the next point applies to the doctor, and a pharmacy is still captured with GPS and a live photo. The list read adds the area's Pharmacy lists and the live places (`loadLivePlaces`); nothing writes to Phoenix CRM.
- **A validated doctor is not photographed again (2026-12-15).** The owner's words: "if a dr is already validated by one of the reps of the dm with photo and location then in customer validation in marketing request no need to capture the dr photo but show for the approvers the dr validation from phoenix crm". In field mode, when the linked doctor is validated and one of his live Phoenix CRM places holds a location and a photo, the form shows that validation in place of the camera ("Capture here instead" gives the camera back). The save copies the place's location and photo onto the customer, credits the rep who took it, and keeps the rep's own date. With two clinics, the one nearest the pharmacies on the form is used. The reach is the pick's own: a District Manager stands on his own reps' validations only. The 4 km rule runs against the clinic's location, and a photo that cannot be opened refuses the save before anything is written. The doctor's photo is never borrowed for a pharmacy; a pharmacy stands by its own rule, below. Approvers see a "Doctor validated in Phoenix CRM" card: who, when, where and the photo, also when the customer has a Marketing photo of his own. Nothing writes to Phoenix CRM. Rule `crm-doctor-proof.ts`, pinned by `tests/marketing-crm-doctor-proof.test.ts`.
- **A doctor validated in Phoenix CRM is validated here, with his signboard photo (2026-12-15).** The owner's words: "if a chosen customer is already validated in phx crm then validate him and in marketing request must appear the signboard photo of customer". The hourly `marketing-list-check` pass runs the form's own save as the customer's owner, whatever state his pharmacies are in, for a customer who waits and for one the desk validated without a photo, who keeps that verdict and gains the photo. It skips a customer a person rejected or took back, an owner who cannot sign in, and a second copy of a doctor the same owner already holds; it never releases a link past the 4 km limit. Nothing writes to Phoenix CRM and nothing is sent. Code `crm-doctor-completion.ts`, pinned by `tests/marketing-crm-doctor-completion.test.ts`.
- **A pharmacy on record needs no photo (2026-12-15).** The owner's words: "regarding the pharmacies if in our database with location and ibn sina or pos code then approve it and mark it as validated but missing code or location then not validated"; for a code Phoenix does not recognise he chose "Not validated". On record means BOTH a location and an Ibn Sina or POS code that Phoenix recognises: in the distributor's own list, approved by hand, or in the sales master. One of the two missing keeps the pharmacy on "Not Usable Yet", on a desk save too, and the screen says which. A live shop photo with its location still passes by itself, whatever the code. With no photo the 4 km limit holds in every save, the form included: a pharmacy on record more than 4 km from the customer keeps that customer's link waiting. A missing location is filled from the same code on a verified Direct Orders pharmacy or a pharmacy on a rep's Phoenix CRM list, never when those disagree about the place. The rule runs at the end of every save and every hour, and moves `pending` forward only: a rejected or removed link, a person's hold, a customer whose verdict a person took back and a wholesaler all stay, and so does the LINK of a pharmacy in another governorate than its code or past 4 km (the pharmacy's own row may read validated). A desk save decides its own customer only: every other customer of the same pharmacy is judged on his own proof. A Super Admin's re-save never takes a usable link's verdict away. `evidence_status` is never set, because there is no photo. Such a pharmacy crosses into Direct Orders on its code and location (next point). Code `pharmacy-on-record.ts` and `pharmacy-on-record-service.ts`, pinned by `tests/marketing-pharmacy-on-record.test.ts`.
- **Validated once, everywhere (2026-12-15).** The owner's words: "in direct orders also if any customer is validated anywhere make it also validated to be placed once is enough and then this customer since have a photo and location then it's a phoenix validated customer", and "if a pharmacy have a location and have a distributor code in pharma overseas or Ibn Sina, then this pharmacy is validated. but have a location. For example, we can pin accurate location to it from its address that came in the distributor sheet." A waiting Direct Orders venue is therefore validated by Phoenix itself on either of two grounds. **The customer:** the Phoenix CRM contact declared on it is validated in Phoenix CRM, or is a validated Marketing customer, with a live photo and a location; both are copied onto the venue as a decided claim with no decider, so every approver opens the same picture. A clinic never stands in for a pharmacy. **The code:** the sales master holds the pharmacy's Ibn Sina or Pharma Overseas code in the venue's own brick, no other venue has it, and a location is on file: the venue's own capture, Marketing, Phoenix CRM, or the sheet's address. A pharmacy with codes in both books is searched under each of them, because another part of Phoenix may know it by the second alone. That location is kept in the venue's `record_*` columns and never as a claim, because nobody captured it for Direct Orders. A validated pharmacy with no location of its own is given one the same way and nothing else about it changes. A pharmacy Marketing validated without a photo now crosses on its code and location, filed in the brick and area of the sales master. It runs when an order is raised (before the hold is decided), when a rep sends evidence, when the venue's customer is declared, and every hour in the `marketing-list-check` job. It never touches a venue a person refused or ruled held, a wholesaler, or one whose location is outside its own area; it never moves a venue to another area; and it never approves an order, whose first rung stays the SFE Manager. **The sheet's address** is trusted only when Google holds exactly one listing of that name in the district and the address itself leads within 300 m of it: measured on 116 pharmacies with a photographed spot, the address alone lands 1,026 m away at the median, while the two together accepted 28, of them 26 within 300 m and the worst at 831 m. Google lets an app keep a place id for good and a point for 30 days, so the hourly job reads each point again at 28 days and moves its copies. Each customer is asked of Google once, and again only when the sheet corrects its name or address or the customer is moved to another town: up to 10 venues and 5 Marketing pharmacies an hour, until the few hundred waiting are done. Code `src/lib/direct-orders/venue-record-validation.ts` and its service, `src/lib/venues/pharmacy-location-on-file.ts`, `src/lib/venues/distributor-address-pin.ts` and its service; table `distributor_address_pins`; pinned by `tests/direct-order-venue-on-record.test.ts`.
- **The requester sees the signboard photo (2026-12-15).** The photo shows under the customer he picks on the request form and inside his own In-approval request, as it already does for every approver. `customer-photo-service.ts` serves it by customer: the viewer must see that customer or have raised a request for him, and anything else reads as not found.
- **The doctor list says who is validated (2026-12-15).** The owner's words: "in customer validation from the drs droplist that appear show who is validated and who is not". Validated means Phoenix CRM holds the doctor `active`: a rep stood there with a location. The list is in two halves, each with its count, and every row says Validated or Not validated right after the name. It opens in full, because an area holds up to 424 doctors and the box used to stop at 100 rows. The other mark, a doctor the employee already holds in Marketing, now reads "already on file" instead of "already validated", so one row never uses the word for two things.
- **Pharmacies within 2 km of the chosen doctor (2026-12-15).** The owner's words: "after i choose the validated dr the system recommends the pharmacies that are within 2000 m". A box above the venues lists them, validated first, then the nearest: the name, the distance, the codes, and "Validated" or what is still missing. The distance runs from the doctor's live Phoenix CRM place, the nearest one when he has several clinics. Two lists feed it: Marketing pharmacies My Venues would offer this viewer, and pharmacies on the Phoenix CRM lists of every line in the areas he reaches, because a pharmacy belongs to its area (owner, 2026-08-19). My Venues and the save use the areas he covers: a manager's own record holds an old region no pharmacy is filed under, so until that evening he was offered only his own team's. A role that only chooses from every area, such as a Product Manager, covers none and is offered what it was before. Where a pharmacy stands is its place or the rep's pin; with neither, it is estimated from the calls made on it, at the point most of them agree on within 300 m, its own calls before those where it was only named at a doctor's, and nowhere when they disagree. Measured that day on the 361 pharmacies holding both: half within 12 m of the pin, 347 within 500 m; only 14 of them had nothing but calls at a doctor's, against 568 of the 1,294 pharmacies that get an estimate, so for those it is less proven. An estimate reads "Nearby" with no distance, and "Needs its location": it fills no location into the form, and nothing sent says it is an estimate, because a distance to a shop a rep never located would tell him his visits are. The change took the validated doctors with a pharmacy near from 150 to 466 of 492 for one district manager, and from 5,117 to 7,431 of 8,884 for the reps on their own lists. One shop on both shows once, as the Marketing one: the same code, or within 200 m the same name or every word of the shorter name. Direct Orders is not read: that day all 116 of its located pharmacies with an Ibn Sina or POS code already stood in Marketing at the same place. Add attaches one on file by its id; any other fills the name and codes of a new venue, at the desk its location too, and its code is checked like a typed one. It saves nothing until Save, and it only suggests: any other pharmacy is added as before and the 4 km rule is unchanged. Beside each doctor in the list stands how many the box will show, "2 pharmacies", counted by the same rule (`GET /api/marketing-requests/nearby-pharmacies?area=`); the names come first and the numbers join them, and a number that could not be read is left out, never 0. A doctor not validated has no location, so he has no number and the box says so. When the Phoenix CRM lists cannot be read, the box keeps what is on file, says some may be missing and offers Try again; "No pharmacy on file" is said only when every list answered. It is on the Validate Customer form for a doctor picked from the list; it does not cover the Not Usable Yet tab. Rules `nearby-pharmacies.ts`, reads `nearby-pharmacies-service.ts`, route `GET /api/marketing-requests/nearby-pharmacies`, pinned by `tests/marketing-nearby-pharmacies.test.ts`.
- **The pharmacies of Customer potential, a search, and no second validation (24 Dec 2026).** The owner's words: "the system should do all the pharmacies that the system recommended in the customer potential and the dm choose what he wants to link also make him able to search by name or code of the pharmacy and if the location of the ph is here and the code then its validated no need to validate it again", then "not only what the reps linked but show all phs within 1500 m of the dr". Until that day the box read Marketing and the reps' own pharmacy lists only, while 12,367 of the 19,960 pharmacies linked on Customer potential came from the distributors' sheets, and 12,324 of those carried a code Marketing recognises. Now the same box brings, for the doctor picked: the pharmacies already linked to him, first and wherever they stand; every pharmacy within 1,500 m by Customer potential's own rules, the sheets' shops included, all of them and every distributor's whatever his line; and what it brought before. A search box finds any other: among the Marketing pharmacies he may attach, on the pharmacy lists of the chosen area, and on the distributors' sheets with that area first (`phx_search_area_pharmacies`; a name inside the region the sheets file the area under, because Delta (3) and the two halves of Upper Egypt are the organogram's alone; a code anywhere). A doctor typed by hand has the search alone. A shop whose code one Marketing record holds is that record, wherever it was found, because Add attaches the record: its own place and standing are told (`onFileRecords`). "Validated" stands beside a pharmacy only where the save would say it: a code Phoenix recognises (`pharmacy-code-recognition.ts`), a location on file (`findPharmacyLocations`), within 4 km, and no code registered in another governorate than the place it was captured in. A location its own code led to is not put to that last check: it read a street called after another governorate as a contradiction for 208 of the 5,830 shops placed that day (`capturedAddressOf`). Added, it shows as a finished card, "Validated. Its location and its code are on file. No photo needed.", with no camera, no map pin and nothing to fill; "Edit details" opens the full form. The server is not told: it places and validates the pharmacy from its own records at the end of the save, as the hourly pass does. For that, Marketing also reads what Customer potential knows, after every place a person gave: a link added by hand, a pharmacy whose code Phoenix matched, and last the point the sheet's shop is offered at. That point is Google's and is kept 30 days, so its copies move or are emptied before it is. A pharmacy's `location_source` says where its location was copied from, null for one captured or pinned for it; only copies are ever moved, so a pin the desk put on the same spot stays. Direct Orders takes neither the point nor any place Marketing alone reads: such a pharmacy crosses when somebody stands at it. What still waits: a pharmacy known only by another distributor's code needs its photo, one past 4 km says so and has no Add, and a spot Google gave to two branches places neither. A doctor with several clinics is measured from the one beside the pharmacy added. Reads `potential-pharmacies-service.ts` and `pharmacy-search-service.ts`; pinned by `tests/marketing-potential-pharmacies.test.ts`.
- Migration `20261023181501_marketing_customer_crm_doctor_link.sql`; pinned by `tests/marketing-crm-doctor-pick.test.ts`.
