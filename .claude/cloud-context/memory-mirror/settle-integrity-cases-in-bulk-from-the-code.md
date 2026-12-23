---
name: settle-integrity-cases-in-bulk-from-the-code
description: "Recipe - settle many Location integrity cases for the owner from the app's own code (settleManyIntegrityCases as B-10), first done 23 Dec 2026 for 52 cases on retired places"
metadata:
  node_type: memory
  type: reference
  originSessionId: f68f912f-5fc1-47c6-a9d6-67d21cbd472c
  modified: 2026-12-23T21:05:37.107Z
---

**Recipe: settle Location integrity cases in bulk, from the code** (first done 23 Dec 2026, 23:04 Cairo, on the owner's words "settle the 52 cases"). Not yet in `docs/owner-operations-recipes.md` and not a job of `scripts/owner-ops.ts`: it ran as a one-off `.ts`. A docs-only pull request is never put to him, so add the recipe there inside the next pull request that touches the integrity board or the runner.

- **What it calls:** `settleManyIntegrityCases(viewer, { caseIds, note })` in `src/lib/phoenix-crm/server/integrity-board.ts`, the same function the board's bulk settle calls. Four columns per row (`settled_at`, `settled_by`, `settled_note`, `settled_flags`), each row stamped with its own flags; cap 200 a call (`INTEGRITY_BULK_SETTLE_CAP`); note required, 500 characters at most; nothing deleted, nobody notified.
- **The viewer:** `resolvePhoenixCrmViewer(access)` on B-10's access built from his real `app_auth_users` row exactly as `liveAccessContext` in `scripts/owner-ops.ts` does. Never a fabricated viewer (Claude Code's safety check refused one on 9 Oct 2026).
- **How it ran:** `node scripts/run-ts.mjs --env <script.ts> --backup <file.json> [--apply]` from the main checkout; dry run first, then `--apply`. The script refuses unless it finds exactly the number of cases he approved.
- **Proof:** read the rows back: `settled_by = 'B-10'`, the note, and `settled_flags` equal to `flags` as sets.
- **Undo:** `reopenIntegrityCase` for each id (all four columns back to null).
- **The script and the list of the 52 ids:** `F:/PHX backup/phoenix-crm-integrity-settle-retired-places-20261223/` (`settle-retired-place-cases.ts`, `cases-before.json`).

**What was settled:** the 52 open `coverage` ("place outside its brick", flag `place_brick_far`) cases whose place has status `retired`. Note used: "The place has since been retired, so the finding no longer describes a place on anyone's list." After it: coverage 197 open, 52 settled; 63 settled on the whole board.

**Why these:** no nightly check reads a retired place again, so since pull request 1471 (a case gives way when the same check no longer finds it) they are the ones that can never give way by themselves. My interpretation: the same holds for any case filed by a nightly check on a subject it no longer reads (4 shared-venue cases sat on venues no longer active on 23 Dec); the owner has not been asked about those.

Related: [[when-he-says-do-it-claude-does-it-from-the-code]], [[the-integrity-board-keeps-the-name-location-integrity]].
