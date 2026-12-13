---
name: sos-owner-eye-page
description: "SOS has a hidden owner page /eye (view any account, changes logged); the owner is set only by SOS_OWNER_ACCOUNT on Railway"
metadata:
  node_type: memory
  type: project
  originSessionId: d316f4da-eb08-4fef-a808-9e16e624b036
  modified: 2026-12-13T17:06:53.416Z
---

Since 13 Dec 2026 (~19:20 Cairo) the live SOS (b3e39fe, store version 23) has the owner's hidden page `/eye`. It lists every account and has View as. Every change made while viewing is logged in `eye_changes`, and server errors are kept in `site_errors`. Anyone but the owner gets the normal 404. The owner is set only by the Railway variable `SOS_OWNER_ACCOUNT` = his gawish.omarr@gmail.com account (91a0a3d1-…), never from a screen. His choice: "See all, change logged". Users are not told; never add a notice to the privacy page. Backup taken before the move to version 23: `/data/backups/pre-owner-eye-2026-12-13.db`. Docs: F:\SOS\docs\eye.md.

**Why:** the owner wanted a third eye on every account that leaves a trail when he changes anything.
**How to apply:** for an SOS "admin account" question, point to /eye; never grant owner rights through the app. Related: [[sos-is-live-on-railway-its-store-is-the-real-one]].
