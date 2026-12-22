# Phoenix CRM — a rep's drop request carries a comment, and the viewer drops many at once

Owner, 2026-10-12: *"when the sfe receives the request to drop from reps i want 2 things — that he can
multi select or select all and drop, and to make the comment required not optional for the reps when
submitting the drop request."*

## The comment

- `parseDropDraft(body, { requireNote: true })` in `src/lib/phoenix-crm/entry-rules.ts` refuses an empty
  comment on **every** reason. Before this it was refused only for "Other".
- It is applied in `createListRequest` (`src/lib/phoenix-crm/server/list.ts`), the rep's own ask, and the
  rep's screen (`DropScreen` in `list-screens.tsx`) says "Required" and refuses before sending.
- `sfeDropFromList` — the SFE Manager dropping a customer off a list himself — is not the rep's ask and
  keeps its comment optional. So does a rep archiving a customer he met outside his list, which is not a
  request at all.

## The bulk drop

- Team tab, requests section, "Waiting for your decision". Each **drop** waiting at the viewer's own step
  gets a tick box, with a **Select all** above the cards. Offered from two drops up (`BULK_DROP_FROM`).
- **Drop the N selected** asks for a confirm, then calls `/api/phoenix-crm/list/requests/decide` once per
  request, **in turn and never in parallel**, with the body the card's own Approve sends for a drop
  (`bulkDropDecisionBody`), carrying the step the screen showed so the stage-race guard still bites.
- No new route and no migration: the district-manager-then-SFE steps, the permission check and the rep's
  notification are the single-request ones. A district manager's approval sends the request on to SFE
  (`final: false`); only SFE's step moves the customer to the Archive. The notice says which.
- A request that cannot be approved is named with its reason and the rest stand.
- Only a drop can be ticked (`isBulkDroppable`): never an add, a grade change, a bring-back, another
  manager's step or a decided request, and a tick on a request that left the screen is dropped from the
  selection before anything is sent (`pruneSelection`).

Logic: `src/lib/phoenix-crm/bulk-drop.ts`. Pinned by `tests/phoenix-crm-bulk-drop.test.ts`.

## The off-plan visits, the same way

Owner, 2026-12-22: *"in Phoenix CRM, in off-plan visits, make me able to multiple select and respond"*.

- Team tab, Off-plan visits. "Approve all" on a card (2026-10-02) covered one rep's one day and only the
  person holding the step, so the Administrator, who holds none, had to press every visit by itself.
- Every visit the viewer can answer now has a tick box, with **Select all** in one bar above the cards,
  then **Approve** or **Refuse** behind a confirm. The step filter, the search and the Rep picker narrow
  what is ticked. A refusal carries one note that every chosen rep reads.
- No new route and no migration: each visit is posted to `/api/phoenix-crm/visits/unplanned` in turn,
  with its own version, so the step, the approver check and the rep's notice are the single-visit ones.
- An approval takes the step the visit is at. One at the manager's step goes on to SFE and the notice
  says so; one at SFE's step counts from then. One that cannot be saved is named with its rep.

Logic: `src/lib/phoenix-crm/offplan-respond.ts`; screen: `offplan-bulk-bar.tsx`. Pinned by
`tests/phoenix-crm-offplan-day.test.ts` (A3).
