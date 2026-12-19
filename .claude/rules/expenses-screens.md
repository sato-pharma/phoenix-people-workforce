---
paths:
  - "app/**/submit-expense/**"
  - "src/lib/outstation/{submit-expense-steps,expense-hexagons}.ts"
  - "src/components/outstation/{expense-heatmap-layer,outstation-pending-actions,submit-expense-my-claims}.tsx"
  - "src/components/employee-portal/personal-expense-workload-dashboard*.tsx"
  - "tests/{outstation-submit-expense-steps,expense-dashboard-hydration,test-account-expense-dry-run,h3-hexagons}*"
---

# Module memory — Expenses — the Submit Expense page, the dashboard, the heatmap and the test account

**Scope:** How the Submit Expense page reads as one step form with My claims under it, the portal expense dashboard's en-US numbers and hydration, the heatmap's dots and hexagons, and a test account's claim that runs every check and saves nothing.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### Moved out of `expenses` on 2026-12-19 (the Submit Expense page, the dashboard, the heatmap and the test account — the file split, see scripts/module-memory/modules.mjs)

- 🔒 **SUBMIT EXPENSE AND EXPENSE SUBMISSIONS ARE ONE PAGE, AND IT IS A STEP FORM** (owner, 2026-10-22: "make it in a form exactly like … log a visit in Phoenix CRM … in every step, show him what should he do in this step and the next", then "the submit expense and the expense submissions to be in one page … in the same form"). The page reads, top to bottom: what is still owed on earlier claims (`OutstationPendingActions` — the departure photo and a missing ticket), the `FormWizard` step form, then My claims (`SubmitExpenseMyClaims`, anchor `#my-claims`). Every step opens with its instruction and the sticky bar says Now / Still needed / Done · Next; after Submit the form shows what is owed in order, departure photo first — it never resets in silence again. Which step needs what lives in `src/lib/outstation/submit-expense-steps.ts`. `/employee-portals/expense-submissions` forwards anyone who can submit to the one page and stays a list only for viewers who cannot (`expenses:read`, no `outstation:create`; the Training Manager and Manager DO submit). Never split them back, never send the form to another page. Pinned by `tests/outstation-submit-expense-steps.test.ts`.
- 🔴 **THE PORTAL EXPENSE DASHBOARD WRITES EVERY NUMBER `en-US` AND DRAWS "LAST DECISION … AGO" ONLY AFTER HYDRATION** (23 Oct 2026, System Audit APP-CDB55BF6): `personal-expense-workload-dashboard.tsx` is re-drawn in the browser, so its text must equal the server's byte for byte. A bare `toLocaleString()` writes the phone's number style (Arabic phone: "١٬٢٣٤ km" against the server's "1,234 km"), and the days-ago label reads the clock — 7 hydration mismatches, 5 people, 8 Aug – 15 Oct. Never a locale-less `toLocale*()` there; a clock-based label goes behind `useHydrated()`. Pinned by tests/expense-dashboard-hydration.test.ts.
- 🔴 **A TEST ACCOUNT SUBMITS AN EXPENSE THROUGH EVERY CHECK AND NOTHING IS SAVED** (owner, 2026-10-28: "be able to submit expense", answered "Runs fully, saves nothing"). Location capture, pricing, the duplicate-trip guard and the photo rules run exactly as for the person it mirrors; `submitOutstationRequest` then returns `dryRun: true` BEFORE its first upload or row, and the form reads "Test claim — checked, not saved". Never move that stop below a write, and never add an outstation path to `TEST_ACCOUNT_DRY_RUN_POSTS` (`src/lib/auth/test-persona.ts`) that does not end in it. Pinned by `tests/test-account-expense-dry-run.test.ts`.
- 🔒 **THE EXPENSE HEATMAP DRAWS DOTS UNTIL SOMEONE PRESSES HEXAGONS** (owner, 15 Dec 2026: "spend as hexagons instead of dots, so dense cities stop hiding their totals under overlapping pins"). `ExpenseHeatmapLayer` opens on Dots; Hexagons fetches `h3-js` then and only then (`loadH3Cells()`, a dynamic import — never a static one) and bins every dot at resolution 5 with `binExpensePoints` (`src/lib/outstation/expense-hexagons.ts`, pure, the cell function injected): spend and trips summed, approved and pending summed APART, and a cell whose dots carried no split prints no approved/pending line. The popup is the dot's own `infoContent`, figure for figure. If the library cannot load the dots are drawn and the screen says why. Pinned by `tests/h3-hexagons.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
