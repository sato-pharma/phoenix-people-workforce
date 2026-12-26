# What speaks about a pair that waits in Pharmacy Master

Pharmacy Master, "To confirm", holds the pairs of distributor codes that may be one pharmacy and are too little certain to
tie. On 26 December 2026 all 10,024 of them were read one by one: 4,040 were one pharmacy and were linked on the owner's
word, and the rest stayed open. The same day he asked for free sources that help with this work. Twenty-six were tried on
the real pairs, nine held, and he answered "BUILD ALL 9". This page is how the nine work, how each was measured, and how
to teach the checker again.

🔴 They sort the list and are shown on the card. Two of them can tie two codes: the ninth, which is a fact and not an
opinion, and since the same evening the first, for the new pairs it is surest of (next section). Everything else waits for
the Super Admin's answer, or is settled by the rules of `match-rules.ts` as before.

## The pairs it links by itself

Asked whether Phoenix may link its surest pairs, he answered "Yes, link them": 0.97 and over is linked each night,
everything below still waits. `surestPairs` takes the pairs this night marked that high, and
`phx_pharmacy_register_link_surest` links them, the surest first, 100 a night at most.

🔴 It never links a pair a person read and left open. The 99.6% was measured on pairs nobody had read. On the evening it was
switched on three pairs stood at 0.97 or more, and two of them had been read that day and left open; the only two wrong marks
of the 454 measured were in that same queue, one of them two people of one family name in one village. So
`left_open_at` was set on the 5,984 pairs read and not linked, and it covers any other pair of the same two pharmacies,
because the night asks about two pharmacies through whichever of their codes agree best. When more waiting pairs are read by
hand, set it on those that stay open.

It also leaves a pair open when one of its pharmacies was linked earlier in the same night (the next night marks it again as it
then stands), when a code of it is held under another brick, and when his own answer of "one pharmacy" would be refused.

What it linked is signed `phoenix-checker` in `pharmacy_register_questions.answered_by_hr_id`; a code it added says "Linked by
Phoenix, 97% sure" on Pharmacy Master. "Not this pharmacy" beside the code undoes it for good. To list them all:

```sql
select answered_at, checker_mark, left_shop, right_shop from pharmacy_register_questions where answered_by_hr_id = 'phoenix-checker';
```

## Where it runs

`runPharmacyRegister` (03:17 Cairo, on the worker) plans the night as before, then lays the evidence beside each question
(`withWitnesses` in `server/register-run.ts`) and saves both together through `phx_pharmacy_register_ask`. If any of it
cannot be read, the questions are saved without it and the older evidence stays.

| Piece | File |
| --- | --- |
| The checker, its features and its limits | `pair-checker.ts`, `pair-checker-model.json` |
| What Google is asked, and what the answer means | `google-places.ts`, `googleAddressIds` in `src/lib/google-maps/server.ts` |
| The six public lists: reading a page, laying a row beside a pair | `directories.ts` |
| The Drug Authority location code | `location-code.ts`, `server/location-code-store.ts` |
| A pair as a reader has it in front of them; the evidence of a night | `pair-witnesses.ts` |
| Asking Google and reading the lists again | `server/witness-sources.ts` |
| The marks, the filter, the evidence on a card and the panel of nine | `src/components/pharmacy-master/pharmacy-register-evidence.tsx` |

## The nine

1. **The checker.** 140 small decision trees over 27 things a reader looks at: how the two names and the two addresses
   compare, how many bricks elsewhere hold the name, the other shops of that name nearby, what is already tied to each side,
   and what Google says. It was taught on the 9,805 pairs whose reading ended one way or the other. On bricks it had not
   seen, a mark of 0.97 or more agrees with the reading 99.6% of the time (454 pairs) and one of 0.10 or less 95.0% of the
   time (2,378 pairs); between them it says "Not clear".
2. **Google place search.** Each address is asked by itself, with its brick. Asked with the name, two
   namesakes of one town were given one place in 40% of the pairs that are not one pharmacy, against 58% of those that are.
   Asked by address, over 6,501 read pairs: 79% of those with one first place are one pharmacy, 68% of those with another
   place in common and 38% of those with none. The checker already weighs it, and it moves the marks a little and no more;
   on a card it helps a person who is looking at a pair that is not clear, where one first place means 82%.
   The search asks for place ids alone, which Google gives free without a monthly limit ("Text Search Essentials (IDs Only)"); an id may be kept for good, so each
   address is asked once. It is asked 500 times a minute at most, because the rest of Phoenix uses the same key, and 700
   addresses a night at most. A night brings a few dozen new ones.
3. **Help at Care**, 4. **Banque Misr Family Care**, 5. **Inaya Egypt**, 6. **MedMisr**: four web pages, read again every
   30 days. A page that comes back under 60% of the rows held was cut or has changed its shape: the older rows stay and the
   panel says so. Phone numbers are dropped before anything is kept.
7. **The applied arts designers' syndicate (EDS) guide of 2017** and 8. **the Cairo commerce syndicate guide**: two PDFs,
   read by hand (below). The first is old and its font loses letters, so it speaks least.
9. **The Drug Authority's location code (GLN).** The track-and-trace system gives every pharmacy one 13-digit number. If a
   sales file carries one under a heading that says so, the import keeps it (`keepLocationCodes`), and the next night two
   codes with one number are tied as a person's record would tie them, and two codes with two numbers are kept apart. A
   number two customers of one distributor share is the distributor's own and is ignored. On 26 December 2026 no
   distributor sent one: the latest 60,000 rows were read.

A list's row is laid beside a pair when its name answers to both names and it stands in the brick's town, or when its
address is like one of the two. At most three are shown. 🔴 A row is something to read, never a count in favour: of the 9,805
read pairs 390 had one, and only the 23 whose row was like both addresses leaned to one pharmacy (15). A row like one
address alone was more often a sign of two shops (17 of 74 were one). So the lists have no part in the mark.

## Teaching the checker again

It learned from 9,805 pairs that were read. They name real pharmacies and this repository is public, so they are kept out of
it. Needs Python with scikit-learn (free).

```powershell
node scripts/run-ts.mjs --env scripts/pharmacy-register/ask-google-for-read-pairs.ts <read-pairs.json> <google-places.json>
```

```powershell
node scripts/run-ts.mjs scripts/pharmacy-register/pair-checker-rows.ts <read-pairs.json> <google-places.json> <rows.json>
```

```powershell
python scripts/pharmacy-register/train-pair-checker.py <rows.json> src/lib/pharmacy-register/pair-checker-model.json
```

The last one prints how often the reading agrees with it on bricks it had not seen. Put those figures beside
`CHECKER_SAYS_ONE_FROM` and here.

🔴 Three traps, each met on the first day:

- A read pair must hold only what a night's run can see. The first set also held addresses from the raw sales files, which
  the run does not read, and the checker looked better than it was.
- "How many other bricks hold this name" is counted over the whole country. Counted over the bricks of the read pairs alone it
  was wrong for 2,840 of the 9,805.
- The figures count only bricks the trees had not seen. The same pharmacy often waits in two pairs, so a split by pair
  would let it mark its own homework.

## Reading the two PDF guides

```powershell
python scripts/pharmacy-register/read-pdf-directories.py commerce_syndicate <Healthcare_Providers.pdf> <entries.json>
```

```powershell
node scripts/run-ts.mjs --env scripts/pharmacy-register/load-directory.ts commerce_syndicate <entries.json>
```

It counts; `--save` writes. The guides are at `cairotog.com/pay/Network/Healthcare_Providers.pdf` and
`eds.org.eg/portal/app/webroot/offices_photos//22/medcal.pdf`.
