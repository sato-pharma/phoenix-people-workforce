# The offer joining form — Submit is the acceptance

Owner rules, 2026-10-08. Module memory carries the one-line rule (`.claude/rules/recruitment.md`);
this is the account.

## The email

The offer email carries ONE button — "Accept the offer — complete your joining form" — and one line:
"If you wish to decline the offer, simply reply to this email." There is no decline button; declines
stay manual on the Offers screen. In the email only, the print-sign-and-return wording is replaced
by "To accept this offer, press the Accept button below."; the attached PDF keeps its signature page.

## The page

The button opens `/join/[token]`, a 100% Sato Pharma page with no login. The token is an HMAC on
`PHOENIX_AUTH_SECRET` (`src/lib/offers/accept-token.ts`), but the offer row is the authority:
`joiningFormState` opens the form only while the offer is `sent`, or `accepted` with no
`employee_hr_id`.

- The candidate READS name, HR ID, job, department, line, area, region, manager, hire date, contract
  type, Sato email and the six pay lines.
- The candidate TYPES only mobile, private email, national ID, gender, birth date, education and
  residence (area from the seat's own bricks, cascading to the governorate, then free-text address).
- The candidate UPLOADS a photo of each side of the national ID card — both required (owner,
  2026-10-08: "make in the form also required to upload a photo of his national ID"). The browser
  shrinks each to 2,000px JPEG before sending, so every photo fits the proxy's 10 MB body; the server
  caps each at 3 MB (three at the cap still fit) and accepts JPG, PNG or WEBP (`validateJoiningIdPhotos`), judged with the answers
  BEFORE the claim. After the record exists they are filed into the Hiring Documents slot whose
  `hiring_document_definitions.joining_form_upload` is `national_id` (migration
  `20261008230000`, which marks the "National ID copy" slot once — never matched on the name
  afterwards), uploaded by the new hire, and the slot is ticked. A filing failure never fails the
  acceptance: the HR alert says the photos could NOT be filed and to ask for them.
- The candidate MAY upload a photo, labelled just "Photo" — never "personal photo" (owner,
  2026-10-08: "upload a photo for him"). His three rulings the same evening: it is OPTIONAL; it
  becomes the new record's Phoenix profile photo (`uploadEmployeePhoto`, `employees.photo_path`)
  AND is filed on Hiring Documents into the slot `joining_form_upload = 'photo'` marks (migration
  `20261009001000`, which marks "(6) personal photos" once); and that slot is NOT ticked
  (`markSubmitted: false` on `attachHiringDocumentFiles`), because it asks for six prints for the
  paper file and HR still collects them. Same type and size checks as the ID
  (`validateJoiningFacePhoto`), judged before the claim; either half failing after the record exists
  is logged and never fails the acceptance.
- English or Arabic (owner, 2026-10-08: "make him able to change language between English and
  Arabic"). A switch in the header bar turns the whole page into Arabic, right to left, in Cairo,
  remembered on that phone (an Arabic phone opens in Arabic). The words live in
  `src/components/offers/joining-form-copy.ts`; values (titles, areas, names, emails) are never
  translated. The Arabic never assumes the reader's gender — "يُرجى" plus a verbal noun, never a
  command form. Every message the check, the submit and the route send is English, translated by its
  exact text (`AR_MESSAGES`), and the test refuses a message with no Arabic.

Opening the link changes nothing — a mail scanner follows every link. Only the POST
(`/api/public/offer-acceptance/[token]`, rate limited) creates the employee, through HR's own Add
Employee chain in its order (`src/lib/offers/joining-form-service.ts`): `upsertEmployee`,
`provisionNewHireAccess`, `openAndAnnounceNewHireMailboxes`. (The iReports360 account-setup notice
that sat between the last two was retired on 2026-11-07 with the vendor CRM.)

## Who is told when an offer is accepted

Owner, 2026-10-09: *"send the notification to SFE and HR and manager and manager of manager"*, his
example being "Omar Arwa (Sohag 1) accepted the offer. Hire date: 11-1-2026."

- HR (the `accepted_offer_alert` audience — Super Admin, HR Operations and, since 2026-10-16, the
  Talent Acquisition seat `HR Resourcing`, by default) keeps the fuller
  notice it always had — the record, the seat, the Sato email, what is left to do.
- A second, short notice (`announceAcceptedOfferToTeam`, event `offer_accepted_team`) goes to the
  **SFE Manager** (by role, so no policy row and no migration), the hire's **manager** and that
  manager's **manager**. Anyone already in the HR audience is left out, so nobody is told twice.
- The manager is the new record's `manager_hr_id` once the joining form made it; before that (HR marked
  the offer accepted by hand) it is the offer's seat, `position_vacancies.manager_hr_id`. A seatless
  offer has no manager to name, and only the SFE Manager is told. A departed manager is skipped.
- In-app, push and Telegram, never email. One per offer (`accepted-offer-team:<offer id>`), fired on
  whichever acceptance comes first. It also fires when the HR audience resolves to nobody.
- Pinned by `tests/accepted-offer-alert.test.ts`, section 6.

## The seat

A Medical Representative or District Manager offer cannot be SENT without its AU organogram seat
(`offerRequiresSeat`); other titles may go out seatless. A record made without a seat is announced
to HR as "created WITHOUT a seat — set the department, line and manager on the Employee Master".

## Pay and payment mode are fixed by title

The owner, asked whether the letter's basic or the Employee Master's basic applies: *"the extra cost
of living and the fuel allowance is fixed per title. And the pay mode is also fixed by title."*

- The allowances come from payroll's own `resolveStandardSalaryAllowances`, fed into
  `deriveSalaryFromNet` with the offer's net (`offers.total_monthly`). The Employee Master's title
  table falls back to 1,500 for an unlisted title, which would have paid a District Manager over the
  agreed net (risk review, 2026-10-08).
- Payment mode (`joiningFormPaymentMode`): two parts for Medical Representatives and District
  Managers, Senior included; one part for every other title. Before this the record took Add
  Employee's "two parts" default. Production on 2026-10-08, among people still employed: Medical
  Representative 75 two parts / 1 one part, District Sales Manager 17 / 0, office titles almost all
  one part. The exceptions (Financial Advisor, HR Section Head) are existing records, left as they are.

## What blocks a submit

- A joiner already on the Employee Master: the national ID or mobile on a current record, or the same
  name on a record created since the offer went out (Add Employee never stamps the offer, so the ID
  alone is not enough). A failed read blocks rather than passes.
- 🔴 **A record whose employment has ended does not count** (owner, 2026-11-01). Someone who resigned
  and returns on a new offer is a new employee with a new record and HR ID; the old record stays
  resigned and keeps its history. "Current" is `isActiveLifecycleStatus` (active, on leave, or no
  status at all), so `resigned`, `terminated`, `inactive` and `declined_offer` no longer block on the
  ID or mobile. The same-name check does not look at status: a record made since the offer went out
  still blocks, which is what stops a second record for a leaver HR already re-hired through Add
  Employee with the ID left blank.
- `employees` has no unique index on `national_id` or `mobile_number`, so one person can hold several
  records. The ID and mobile read takes no limit, because `limit(1)` could return a leaver's row and
  hide a current employee's. If a step after the write throws, the record is found again by the HR ID
  minted for this submit and the national ID together, never by the national ID alone, which could
  stamp the offer with the old record.
- The rest of the system reads `employees` by HR ID, so a second record with the same ID or mobile
  changes nothing there. The employee import (`app/api/imports/employees/confirm/route.ts`) upserts on
  `hr_id` and only writes the national ID as a value; checked 2026-11-01, along with the database's
  functions and triggers, none of which match on either column. The WhatsApp inbox's link picker
  matches by phone and offers both records for a person to choose between.
- An offer with no readable start date: the page says "Your start date is being confirmed" and the
  submit is refused, and HR is told.
- 🔴 **No offer is SENT without a start date** (owner, 2026-10-08). One went out without one that
  evening and its button could only say "Your position is being confirmed". The send refuses it
  (`OFFER_START_DATE_REQUIRED_MESSAGE`, `src/lib/offers/send.ts`) and the composer says why before
  saving. A sent offer cannot be edited, so one already out without a date is withdrawn and reissued.

Pinned by `tests/offer-joining-form.test.ts`.

## Hiring documents, the postponement and the medical-insurance answer (owner, 2026-12-09)

His words: read male or female from the national ID; every joiner uploads the hiring documents; a
missing one lets the joiner postpone the hire (2 days, 5 days, a week, or a number of days he types);
he is not hired until they are uploaded; the email explains it in English and Arabic; last, ask
whether he wants the GlobeMed medical insurance.

- **Gender is never asked.** `readEgyptianNationalId` gives it (13th digit: odd = male); the page
  shows it read-only and the server takes it from the ID.
- **The documents** (`JOINING_FORM_DOCUMENTS`, `src/lib/offers/joining-form.ts`): required from
  everyone — original qualification certificate, birth certificate, work record (Kaab El Amal),
  criminal record certificate (required since 10 Dec 2026, the owner's word) and the national ID
  photos the form already takes; required from men — the military service certificate; optional —
  clearance from the last employer (Form 6), social insurance print, medical check (Form 111). JPG, PNG, WEBP or PDF, 5 MB each.
- **Each document uploads the moment it is chosen** (`POST /api/public/offer-acceptance/[token]/documents`,
  multipart `field` + `file`), into `offer_joining_documents` and private Storage, so a reload or a
  postponed hire finished days later keeps it. Rate limits: 60 an hour per link, 120 per address.
- **Submit with every required document** makes the record exactly as before, then files each
  document under the employee's hiring documents by its slot (`attachHiringDocumentFiles`).
- **Submit with one missing** (`postponeJoiningForm`) accepts the offer WITHOUT making the record:
  the offer is stamped awaiting documents, `offer_joining_pending` keeps the answers, the chosen days
  and the ID photos, and HR hears it on Telegram (`offer_joining_documents_pending`). The link then
  opens the documents page; the last required upload — or the "Complete my hiring" button
  (`action=complete`) — runs `completeJoiningDocuments`, the same gates and chain as Submit. **The
  hire date — and the day the salary counts from — is the day the last required document arrived**
  (owner, 2026-12-09), never before the letter's start date (`joiningHireDateAfterDocuments`). The
  postponed date he chose is only when the hire falls due, never his first day.
- **The work record alone may come later** (owner, 2026-12-17: "only for Kaab El Amal it is required,
  but only in it I can choose a day, maximum 15 days from the hiring date"). On Submit and on the
  documents page its row offers a day, from today to 15 days after the hiring date
  (`workRecordDateWindow`). With a day chosen it no longer holds the hire (`documentsHoldingHire`);
  every other required document still does. The record is made without the paper, the day becomes the
  slot's deadline on Hiring Documents (status missing + `due_date`, the one place it is kept), HR's
  alert names it, and the same link then takes that one upload (`readOwedWorkRecord`,
  `fileOwedWorkRecord`) until it arrives, also after the day has passed. HR moving the deadline
  moves it for him; HR marking the paper received closes the link.
- **The overdue-accepted-offer check** waits for the postponed date before it reports such an offer.
- **The insurance answer is required, last before Accept.** Yes or no goes through
  `recordJoiningFormInsuranceChoice` (`src/lib/medical-insurance/service.ts`): yes puts him on the
  Medical Insurance list, no excludes him, both automatically.
- **The email** (`renderHiringDocuments`, `src/lib/offers/render-email.ts`) adds a bilingual panel
  inside the answer block — one English–Arabic row per required document and the postponement
  sentence — and the same text in the plain-text part. The Arabic is gender-neutral.

