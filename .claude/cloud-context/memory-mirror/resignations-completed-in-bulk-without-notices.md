---
name: resignations-completed-in-bulk-without-notices
description: How 37 approved resignations were marked completed on 23 Dec 2026 without a notice each; read before closing leftover approved exits again
metadata:
  node_type: memory
  type: project
  originSessionId: ba360fcc-7932-43ab-9c22-915174325b51
  modified: 2026-12-23T21:02:29.536Z
---

On 23 December 2026 the owner said "Complete the 37" (approved exits past their last day, no notices). All 37 are completed; Momen Shehata (AI-0001) was left "submitted", because its decision is the owner's.

**Why:** pressing Complete on the screen (`runResignationWorkflow`, action `complete`) sends one "Resignation Completed" notice per person, so 37 presses are a bulk send. Exits filed from the Employees page already end the person at once (status, payroll, sign-in, CRM id, seat, vacancy), so an old "approved" row is only missing its final mark.

**How to apply:** first prove for every row that the four steps of Complete already hold: employee resigned or terminated, off payroll and off the chart with no CRM id; no active login or access profile; no open or future seat span in `au.occupancy_history`; `vacancy_id` set. Then, in one transaction that refuses unless the count matches, set status and exit_status `completed`, completed_at, completed_by, updated_at, append `[iso] B-10: complete` to workflow_notes, and write one `audit_logs` row (entity_type `employee_resignation`) each with the old values. If any step does not hold for someone, that person goes through the app's own Complete instead. No reader (payroll, deductions, leaver papers, retention) treats approved and completed differently.

Undo: the 37 audit rows with summary "Resignation marked completed; no notice sent." hold the previous values.

Seen the same day, not corrected: Omaima Wael ElHabashi has two employee records with one national ID (AI-0009 Anti Infective, PD-0039 Pedia); the Pedia one is hired 7 November 2026 and left 31 October 2026.

Related: [[when-he-says-do-it-claude-does-it-from-the-code]], [[never-fire-bulk-emails-ever]]
