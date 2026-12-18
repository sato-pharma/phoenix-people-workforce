---
name: no-header-text-under-page-titles
description: "Owner rule 17 Dec 2026 — no page draws a sentence under its title; AdminPageHero and EmployeePortalPageShell no longer render `description`"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 114087bb-5702-4551-a324-809251a579e3
  modified: 2026-12-17T05:58:19.564Z
---

No Phoenix page shows explanatory text under its title. The owner, 17 Dec 2026 ~07:55 Cairo, about the Potential vs sales header: "remove this shitty irrelevant text here and in every other page", then "remove all header texts balash lak w kalam maloosh lazma" (stop the chatter, it's useless).

Done in PR 1247 (branch `codex/doctor-potential-sales`): `AdminPageHero` (src/components/admin/admin-design-system.tsx) and `EmployeePortalPageShell` (src/components/employee-portal/enterprise-shell.tsx) keep the `description` prop so ~339 pages compile, but draw nothing for it. Also removed: the coaching review's header line and the production planner's header subtitle.

**Why:** he finds the sentences irrelevant filler that restates the page.
**How to apply:** never add a header sentence back, never re-render `description`, never put a rule paragraph at the top of a new page; the title, the controls and the figures are the page. Related: [[the-one-form-design-every-form-wears-the-adr-wizards-skin]].
