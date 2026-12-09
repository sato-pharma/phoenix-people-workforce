---
name: rep-development-settings-save-recipe
description: "How to save the Rep Development Settings tab (focus products, pharmacy visits, overdue days, reminders) on production as B-10 from the code, without his Chrome."
metadata:
  node_type: memory
  type: reference
  originSessionId: b20667f1-4988-4dcd-99de-b8ceb6ac416d
  modified: 2026-12-09T15:33:07.535Z
---

Recipe used on 9 Dec 2026, 17:30 Cairo, when he said "set the Rep Development focus products and pharmacy visits". Module: coaching / rep-development ([[when-he-says-do-it-claude-does-it-from-the-code]]).

- Write an untracked `.tmp-*.mts` scratch file in a `_wt-*` worktree and run it with the repo's alias loader. Never commit it, and delete it after.
- Access: read B-10's single row in `app_auth_users` (`is_active=true`, `is_test_persona` not true), then build it with `createAccessContext({ hrId, loginId, role: parseRoleStrict(row.role), source: "session" })` from `@/lib/auth/permissions`.
- Read the current state with `service.getRepDevelopmentSettingsView(access)` (`@/lib/coaching/rep-development/service`). It returns `settings`, plus `lines[].products` (the codes each line offers).
- Build the WHOLE input: `coachingOverdueDays`, `focusProducts.{cns,anti_infective,pedia}.{productCodes,targetSharePct}`, `pharmacyCallsPerDay`, `reminders`. Carry over anything he did not change from `current.settings`. A partial or empty save is refused.
- Do a dry run first: `settings.repDevelopmentSettingsProblems(input)`, and check each code is in its line's `products`. Then save with `service.saveRepDevelopmentSettings(access, input)`.
- Prove it by reading `rep_development_settings` id=1 (`rules, updated_at, updated_by`) on production. `updated_by` must be B-10.
- To SHOW it in a tab that is already open, use `location.reload()`. Navigating to the same `...#settings` address only changes the hash, so the panel keeps its old pre-save read and still says "Not saved yet".
- Codes saved on 9 Dec: CNS TE001–TE005, CO001–CO004, RI001–RI003. Anti Infective RO001, SA001. Pedia GU001, IV001, LA001, LA002. All at 30%, with 2 pharmacy visits a day.
- `scripts/owner-ops.ts` has no rep-development job yet.
