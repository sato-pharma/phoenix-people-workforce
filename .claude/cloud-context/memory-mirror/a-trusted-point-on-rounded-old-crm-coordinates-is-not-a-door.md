---
name: a-trusted-point-on-rounded-old-crm-coordinates-is-not-a-door
description: "Phoenix CRM trusted point — old-CRM check-ins saved as two-decimal coordinates fake a perfect agreement (\"spread 0\"); never validate on such a point."
metadata:
  node_type: memory
  type: project
  originSessionId: c35410f3-e536-489a-a8ec-552c02cb6076
  modified: 2026-12-08T16:20:16.136Z
---

Some old-CRM (iReports360) check-ins were saved with coordinates rounded to two decimals (about a 1 km grid).
`previewTrustedPointFor` counts them as readings, so many of them "agree" exactly and the preview answers
`canApply: true` with a point like `30.56, 31.01` and **widest spread 0 m**. That point is a grid corner, not a door.

Found 8 Dec 2026 on Salma Sabry's list (Anti Infective, Menoufia 1, `SEAT-AIF-REP-D12`): the previous rep Warda
Farhat's check-ins were 80 to 90% two-decimal. For حازم حمد the rounded point was about 500 m from the real door
(Nada Saied's CNS check-ins on her own contact number), for علي عبداللاه 623 m from the CNS line's validated place.
The owner was asked and answered "check old CRM check ins"; the four rounded ones were NOT validated on a trusted
point (two went through `crm-same-customer` instead, حازم حمد and فاطمة طلبه stayed waiting). No trusted place
made before that day sat on the grid (0 of 99 active trusted places).

**Why:** a photo-less validation on a point up to 1 km off puts every later visit "far" from the place and is
the kind of validation the owner had undone on 20 Nov 2026.

**How to apply:** before any `phoenix-crm-trusted-point.ts --apply`, read the preview's point and spread. A point
with two decimals and spread 0, or `sources.phoenix = 0` with every agreeing check-in at one identical coordinate,
is rounded: count `lat = round(lat, 2) and lon = round(lon, 2)` on the contact's rows in `crm_checkins_unified`.
Leave it waiting, look for the same doctor on the area's other lines (`crm-same-customer`), and say so. The rule
itself (`src/lib/phoenix-crm/trusted-point-rules.ts`) drops rounded old-CRM readings only from PR 1023 on
(sato-pharma/phoenix-people-workforce#1023, opened 8 Dec 2026, not merged when this was written): once the tree
you run from holds it, the script's "Read:" line says "(N on rounded two-decimal coordinates, not counted)" and
such a row answers "no trusted point" by itself. On a tree without it, the manual check above still applies. Related:
[[when-he-says-do-it-claude-does-it-from-the-code]].
