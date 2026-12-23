---
name: approved-building-does-not-validate-the-hospital-row
description: "Phoenix CRM - an AM hospital captured as a building and approved stays \"To validate\" on the rep's own list; how it was fixed with the ORIGINAL approval date, never today's"
metadata:
  node_type: memory
  type: project
  originSessionId: 8612f11d-d22f-4f5f-9dd8-270a771e4629
  modified: 2026-12-23T19:35:07.866Z
---

A rep can photograph a hospital as a **building** (`phoenix_crm_shared_places`). The owner approves the building, but the
hospital's own AM row in `phoenix_crm_customers` stays `pending` until somebody is seated or validated there. To him that reads
as "it was validated, now it is not".

First case, 23 Dec 2026: مستشفى نقاده العام, Ghada Mohamed (Anti Infective, Qena 2). Building photographed 25 Nov 2026 11:49,
approved by the owner 29 Nov 2026 16:24 Cairo; the row had never been validated.

**Why:** his words, 23 Dec: "Never show with today date. Show with the date it was validated and approved in it. Very important."
Every app door stamps `now()`, so none of them can do this.

**How to apply:** one guarded transaction on production, copying the shape of a hospital approved on Place checks:
a place with the building's photo, point and `captured_at` (`trusted_basis.kind = 'approved_building'`, hours left empty, never
invented); a review `approved` with the building's `decided_at` and decider; the customer `active` with `validated_at` and
`status_changed_at` = the building's `decided_at`, `validated_by_hr_id` = the rep; one `validation_review_approved` event on
that date whose details carry `recorded_at` (the real day it was written) and why. Then `restampVisitLocations(..., scope
"unplaced")`: it timed out on the main laptop at under 1 GB free and ran in seconds through `spare.ps1`.
Do NOT call `shareAcrossLinesQuietly` for it: it stamps the other lines' copies with today's date. For another line's copy, in
one transaction call `phoenix_crm_share_line_validation` and then set `validated_at`, `status_changed_at`, the new place's
`created_at` and the event's date to the source's `validated_at`, with `recorded_at` in the details. Done for Pedia's Qena 2 copy
(vacant seat) the same evening, on his "Validate Pedia too".
