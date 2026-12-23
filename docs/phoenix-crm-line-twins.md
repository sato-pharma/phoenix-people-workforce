# Validated on one line is validated on all three

**Owner, 12 November 2026 (Cairo, about 22:00–22:40):** if a doctor is on the CNS, Anti Infective and Pedia
lists of the same area — different reps, same area — and he is validated on one of them, he is validated on
all three. Only customers **validated in Phoenix CRM** are compared (never the old CRM's contacts), and where
two validated rows of the same doctor disagree on where he is, they are **merged** onto one point. Asked which
of the two halves he wanted ("Waiting ones join it" / "Merge validated twins only" / "Both"), he answered
**"Both"**.

Rules: `src/lib/phoenix-crm/line-twins.ts` (pure). Doors: `src/lib/phoenix-crm/server/line-twins.ts`.
Database: `supabase/migrations/20261112221819_phoenix_crm_line_twin_validation.sql`. Pinned by
`tests/phoenix-crm-line-twins.test.ts`. One-off country pass: `scripts/phoenix-crm-line-twins.ts`.

## Who is a twin of whom — `areLineTwins`

Two customer rows are the same doctor on two lines when ALL of these hold:

- same world (real with real, test with test), **different seats on different lines**;
- the two seats share an **area code** (every area has one seat per line — CNS, Anti Infective, Pedia);
- the same list (AM with AM, PM with PM — pharmacies are never compared);
- each name has **at least three words** (two words — "Ahmed Mohamed" — is a hundred doctors), and
  `sameName` (the Customer matches board's own comparison: Arabic letter forms, spacing, the doctor prefix)
  says they are one name;
- no speciality clash (`specialityFamily`), when both rows name one;
- on the AM list, **the same kind of facility** (`sameFacilityKind`, below).

### Two facilities of different kinds are never one — `sameFacilityKind`

**Added 16 November 2026**, after the audit found the rule had treated the Kom Hamada fever hospital and the
Kom Hamada general hospital as one account: "مستشفى كوم حمادة" and "مستشفى حميات كوم حمادة" share three
words and `sameName` says yes. The owner's choice ("Fix rule + review list") was to stop two facilities of
different kinds from ever pairing or merging.

`facilityKindOf` reads the kind words of an account name (fever, chest, children, psychiatric, eye, liver,
oncology, insurance, university, teaching, women, bones, kidney, heart, burns, urology, skin, dental,
diabetes, emergency, isolation, dispensary, institute, centre, clinic, unit, health) and its descriptors
(general, central, specialized, private, comprehensive, international), each folded off a leading و / ال /
لل. Two AM rows are twins only when their kind words are the same set and they carry no two different
descriptors: one row leaving off "العام" is still the general hospital; "حميات" on one row only is not.
PM rows are people and are not read for kinds.

The names written another way — a word spelled differently, reordered, a middle name left out, the same phone
or old-CRM contact — are never twins: they go to the Super Admin's **Same customer, other line** list
(`docs/phoenix-crm-line-lookalikes.md`), which validates only on his confirmation.

## The two halves

### 1. Merge — two validated rows, two points within 150 m

When both rows are validated and their places sit apart (more than 1 m, at most `AGREE_METERS` = 150 m), the
weaker one is moved onto the stronger one's stored point and location, through the audited
`phoenix_crm_move_place` with the reason `LINE_TWIN_MOVE_REASON`. Strength (`compareAnchors`): a place the
Super Admin moved > a shared place > a trusted point > a photo's own reading > a pin; then the one more of the
twins agree on, then the better accuracy, then the earlier capture. Only photo and pin places are ever moved —
a moved, shared or trusted place is someone's decision and is never overwritten. Two points farther apart
than 150 m are left alone: they may be two clinics.

### 2. Share — one waiting row, a validated twin

A row still **To validate** (`status = pending`) whose twin is validated is validated with the twin's places
(up to five, never two within 150 m), by `phoenix_crm_share_line_validation`. Each copy is a place row with
`point_source = 'line_twin'`, **no photo**, and `trusted_basis = {source: "line_twin", source_place_id, …}`.
The validation is recorded in the name of the source's validator. It is never shared when:

| Skip reason | Why |
| --- | --- |
| `in_review` | his own capture is waiting for the Super Admin — that decision comes first |
| `rejected_capture` | his own last capture was **rejected** — the Super Admin confirms the other line's validation on Same customer, other line (below) |
| `drop_requested` | a drop is asked for him |
| `full_name_held` / `needs_full_name` | his full name is held or still needed |
| `two_on_one_line` | two different validated doctors of this name on one line — whose place is it? |
| `two_doctors` | the validated twins disagree by more than 150 m — two clinics, or two doctors |
| `twice_on_this_list` | he is on his own list twice — the same-seat duplicate merge comes first |

The RPC re-checks under the row's lock and answers `{skipped: …}` if the row stopped waiting in the meantime.

### A rejected capture is never undone in silence (owner, 23 November 2026)

> "If this doctor have more than one validation by more than one rep, then check those more validations.
> Okay, so I must know that this is one customer, but it has those validations."

On 20 Nov (03:20) and 22 Nov (21:04) this rule validated two doctors — جوزيف محروس تادرس on CNS and
عبد الله على الاسود on Anti Infective — from another line's capture, hours after the Super Admin had rejected
their own captures (a missing timetable; a photo of paper). Nobody told him. Four more such doctors were his own
"Same customer" clicks on 19 Nov, and those were his decisions.

So the rule now reads each waiting row's **latest decided validation review** (`kind = 'validation'`,
approved or rejected). When it is a rejection (`lastRejectedAt`), the rule skips the row
(`rejected_capture`) and the pair goes on **"Same customer, other line"** as a **Certain** card, with the
warning "This row's own capture was rejected on … (reason). Judge the other line's validation below before
confirming." beside the other line's photographs and evidence. Only his **Same customer** validates it
(`docs/phoenix-crm-line-lookalikes.md`). A row whose latest decision was an approval (then reopened) is
shared as before.

**A rejected building counts too (17 December 2026).** Rejecting a polyclinic sends every doctor seated in it
back, and writes no review for any of them, so the rule saw no rejection and would have validated them from
another line. `loadBuildingRejections` reads it from the places: a building's rejection retires the building
and its seats at one instant, so a retired seat whose `retired_at` equals the retired building's
`decided_at` is a rejection on that date. A later approval still answers it, and a place taken out of a
building that is still in use is not a rejection.

### 3. A clinic added later follows — two validated rows, one door in common (owner, 24 December 2026: "Fix it")

The share copies places only to a row still waiting. A clinic one line added after the other lines were validated
never reached them, and a rep standing at that door was refused as far: a CNS doctor in Alexandria had two clinics,
the Anti Infective list held one, and its rep was refused nine times on 6 December, 2.3 km from the clinic she had.
Seven such rows on production were filled on his "Copy all 7"; this rule fills the next one by itself.

`planLineTwinClinics` gives a validated row the clinics its validated twin has and it lacks. All of these hold:

- the two rows **already stand on one door** (two active places within 150 m, a copy counting as his). One name on
  two lines with no door in common may be two doctors, so nothing is copied;
- the clinic is the twin's own (never a copy) and its validation is **not waiting** for the Super Admin. A clinic
  held for him follows when he approves it;
- it is not within 150 m of a clinic the row has, and **a person did not take it off that list**: only a place the
  system itself retired comes back;
- never past five places, never when two rows of the name sit on one line or on his own list, never for a row with
  a drop asked.

`phoenix_crm_copy_line_clinics` (`supabase/migrations/20261224002343_phoenix_crm_copy_line_clinics.sql`) asks every
guard again under the seat's lock and writes the same `line_twin` copy the share writes, with one `place_added` event
in the system's name. **No visit is measured again**: "Add another clinic" measures none either, and visits keep the
distances they were logged with. It runs at the end of `shareAcrossLinesQuietly` for a validated customer, and
**"Add another clinic" (`addPlace`) now calls that too**. Nobody is told: the clinic is simply on the list.

## The copy follows its source — `phoenix_crm_places_line_twin_follow`

A trigger on `phoenix_crm_places`: when a source place is **moved**, its active copies take the new point;
when it is **retired** (removed, refused, rejected), its copies are retired and any customer left with no
active place goes back to To validate. The app then re-measures those customers' visits
(`followLineTwinCopiesQuietly`), and a doctor sent back is offered again to any twin still validated.

## Where it runs

After every validation, through `afterResponse` so no rep waits for it (`shareAcrossLinesQuietly`): a rep's
own validation (`list.ts`), an approved review, a restored validation and a confirmed place
(`validation-reviews.ts`), a held signboard the system approves (`signboard-holds.ts`), a trusted point
(`trusted-point.ts`) and an approved polyclinic's seated doctors (`shared-places.ts`). A move or a removal
(`place-move.ts`) and a rejection or refusal (`validation-reviews.ts`) carry the copies with them.

### Whichever side comes second (owner, 17 December 2026: "FIX THE FAULT")

Until then only a validation asked, and `shareAcrossLinesQuietly` returned at once for a customer still
waiting. On production 21 doctors were left waiting for a photo another line had already given:

- **14** were loaded from a list sheet on 29 November, after their twins had been validated;
- **7** had a twin validated by the SFE step of an add request — `phoenix_crm_decide_request` sets
  `validated_at` itself, and that door never called the rule;
- and a copy whose source was removed was never offered to the third line, though this page said it was.

So a customer who **arrives** waiting is now offered to the twins validated before him: a loaded sheet
(`list-template.ts`), a decided add, drop or bring-back, a withdrawn drop, SFE's own bring-back, a move to
another rep and a completed name (`list.ts`), a corrected name (`customer-name-edit.ts`), a move between AM
and PM (`customer-list-type.ts`), an approved full name (`full-name-reviews.ts`) and a reversed drop
(`administrator-reversals.ts`).

- **He alone changes** (`planSharesAfter`). A waiting arrival never moves a validated place and never
  shares anybody else; only a validation opens the name's whole family.
- **A list of customers is one read per area**, never one each: a sheet holds hundreds.
- **A new door that puts a customer on a list, completes his name or validates him calls it too**, through
  `afterResponse`. Pinned by `tests/phoenix-crm-line-twins-arrivals.test.ts`, which calls the doors.

## What it partly supersedes

- "A validated location is fixed; only the Super Admin moves it" — the system now also moves a validated
  place, and only onto a twin's stronger point within 150 m, through the same audited move.
- The master list "never moves a rep's place" — the same exception.
- "A venue is visible only to the seat that captured it" — unchanged: a copy is a place row on the twin's own
  seat, never a shared venue.

## The boards skip the copies

A copy has no evidence of its own: Place checks (`loadValidatedPlaces`), the Place matches and Customer
matches boards and Places to recheck all read `.neq("point_source", "line_twin")`. Its source is on them.
The night signboard sweep never sees one (it reads only places with a photo), and the silent integrity
filers skip them too — the coverage pass and the visit-against-photograph pass (`silent-detectors.ts`) and the
replayed-point read (`location-integrity.ts`): a copy repeats its source's exact point under the system's name,
so it would file a second flag on the same evidence, or read as a replay.

## The country pass

Dry by default (`--apply` to write, `--test` for the test world). The dry run on 12 November 2026 planned
179 merges (179 doctors), 277 rows validated across the lines, and 11 left waiting (10 on their own list
twice, 1 with two validated doctors of the name on one line). A bulk production change: announce the counts
before `--apply` (AGENTS.md §8).
