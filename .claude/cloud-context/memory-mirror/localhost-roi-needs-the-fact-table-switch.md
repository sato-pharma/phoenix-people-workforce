---
name: localhost-roi-needs-the-fact-table-switch
description: "localhost showed Attributed sales 129,096 against 178,260 live because the spare's .env.local lacked NEXT_PUBLIC_SMI_USE_FACT_TABLES=true; added 23 Dec 2026, must be added again after a spare rebuild"
metadata:
  node_type: memory
  type: reference
  originSessionId: 1b1d6511-6cf8-499b-80b4-e7b0b4f274e3
  modified: 2026-12-23T00:55:58.058Z
---

The ROI Dashboard picks its database function from one setting, `NEXT_PUBLIC_SMI_USE_FACT_TABLES`
(`getSalesMarketingDashboard`, `src/lib/sales-marketing-intelligence/service.ts`). `true` (production) runs
`phx_marketing_roi_fast`; missing runs the older `phx_marketing_roi_customer_dashboard`, which leaves out direct
orders. On 23 Dec 2026 localhost lacked it and showed 129,096 and "raw rows 0" against 178,260 and 78 live.

- **Fixed 23 Dec 2026, about 02:50 Cairo:** `NEXT_PUBLIC_SMI_USE_FACT_TABLES=true` added to the spare's
  `~/phoenix/phoenix-workforce/.env.local`. After the dev server's own memory restart, every card matched the live
  function, for the full history and from November 2026.
- **It comes back after a spare rebuild:** `spare-rebuild.ps1` sends THIS laptop's `.env.local`, which does not hold the
  switch (it is hard-linked to every worktree, so it was left alone while other sessions were live). Add the line on the
  spare again after a rebuild.
- **A picture or figure of the ROI pages taken on localhost before 23 Dec 02:50 is wrong**; a local script run with
  `--env` on this laptop still takes the older function.

**How to apply:** a localhost figure that disagrees with live → compare the switches in the spare's `.env.local` with the
production service's before suspecting the code. Related: [[marketing-roi-three-engines-divergence]],
[[vercel-workspaces-and-smi-flag]].
