---
name: moving-a-crm-customer-between-am-and-pm-has-no-app-door
description: "A Phoenix CRM customer's AM/PM list moves through ONE function since 5 Dec 2026 — phoenix_crm_change_list_type, the Super Admin's \"Move to PM / AM\" on Place checks — because the value is COPIED onto the plan item, the visit and the request, so a move is four tables plus a `list_type_changed` event; never a hand UPDATE again."
metadata:
  node_type: memory
  type: project
  originSessionId: ee35f02f-28ec-4203-94bc-19b0b160975c
  modified: 2026-12-05T11:54:19.407Z
---

**Since 5 Dec 2026 there IS an app door** (owner: *"make an option for the admin to change from am to pm
or vice versa"*). `phoenix_crm_change_list_type(p jsonb)` (migration `20261205114451`) moves one customer
AM ⇄ PM, optionally setting his TYPE in the same call (an AM hospital → a PM Polyclinic), under the seat's
advisory lock, and writes one `list_type_changed` event (`from`/`to` list type and type, row counts,
reason). The Super Admin's control is **Move to PM / Move to AM** under Edit name on every Place checks
row (`src/components/phoenix-crm/customer-list-type-switch.tsx`, gated by the same
`PlaceCheckNameEditProvider` as Edit name), posting to `/api/phoenix-crm/customer-list-type`
(`server/customer-list-type.ts`, `canChangeCustomerListType` = `canDecideValidationReviews`). A pharmacy
is refused (`phoenix_crm:pharmacy_list_type`). **A session asked to move one does it by calling that
function on production — never a hand UPDATE** (the do-it-yourself-from-the-code golden rule).

**The value is COPIED, not joined, which is why it must be the function.** `list_type` lives in four
places, and different screens read different ones — `day-detail.ts` and `team-calendar.ts` read the
VISIT's copy, `monthly-plans.ts` and plan-vs-actual read the PLAN ITEM's, the list board reads the
CUSTOMER's:

| Table | What it is |
| --- | --- |
| `phoenix_crm_customers` | the list entry |
| `phoenix_crm_plan_items` | copied at save — `check (list_type in ('AM','PM'))`, no `Pharmacy` |
| `phoenix_crm_visits` | copied at capture |
| `phoenix_crm_list_requests` | copied on an add/drop/grade request |

`phoenix_crm_countable_visits` is a VIEW over `phoenix_crm_visits` and follows by itself. Leave one
copy behind and the halves disagree silently — the AM · PM · Pharmacies golden rule counts them
apart, so the wrong half is a wrong figure on two boards with nothing red anywhere.

**The daily caps are SAID, not refused** (`phoenix_crm_settings`: `pm_daily_cap` 15, `am_daily_cap` 5):
the function returns `over_cap_days` for plan days from today (Cairo) on, and the screen prints them.
**The monthly frequency target changes with the move**: `grade_targets` is AM A=1 / PM A=3 B=2 C=1,
so an A moving AM→PM triples his required visits for the month.

**Done by hand once before the door existed: مستشفي المهدي** (pedia, B-100) AM→PM on 2026-10-03.
**First move through the function: مستشفى دار الحياه بدمياط الجديدة** (CNS seat D26, Ahmed Helal,
Delta (2)) AM / Private Hospital → PM / Polyclinic on 2026-12-05 at the owner's word — customer + 5 plan
items (17, 23, 24, 29 Nov, 5 Dec), 0 visits, 0 requests, no day over the PM cap.

Related: [[a-pharmacy-check-in-counts-as-the-pharmacy-visit]].
