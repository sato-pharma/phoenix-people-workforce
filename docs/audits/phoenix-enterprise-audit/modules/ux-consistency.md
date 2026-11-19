# UX consistency and the design system — audit record (prefix `UXS`)

Baseline: `origin/main` at `10e3a1486`, audited 13 November 2026. Read-only. Scope: `app/` (excluding `app/dev`) and `src/`, web application only.

**Method note, said once.** Everything here is a code-based observation, not a runtime measurement. Counts came from read-only Node scripts that walked `src/` and `app/` (6,235 source files, 1,783 `.tsx`, 516 pages) and counted regular-expression matches; the pattern is quoted beside each number. No page was loaded in a browser, so anything about how a page looks, fits or behaves at a width is **UNVERIFIED** and names the page and width to check. Regex counts over-count comments and strings and can under-count spread-over-lines JSX; a count is "the number the pattern returned".

## 1. Cluster summary

This is a cross-cutting subject, not a module. It covers the shared UI layer (`src/components/ui/`, 30 files, ~4,900 lines), the two shell design systems (`src/components/admin/admin-design-system.tsx`, `src/components/employee-portal/portal-primitives.tsx` and `enterprise-shell.tsx`), the CRM and resignations local kits (`src/components/phoenix-crm/ui.tsx`, `src/components/resignations/resignations-ui.tsx`), and how 516 pages use them.

Overall condition: **the look is held together by tokens and ratchets, not by components.** The locked look is in good mechanical shape (radius tokens are 0, form skin is pinned at zero self-skinned controls, five ratchets with counted baselines). Page anatomy is largely shared (about 90% of real pages reach a hero/shell component within three imports). The weak layer is the *behavioural* primitives: there is no shared dialog, no shared confirmation, no shared empty state, no shared table primitive, and validation is hand-written everywhere. The result is ~60 hand-built overlays, 58 `window.confirm` sites, 30+ per-module empty-state functions, 157 files drawing raw `<table>` with no shared shell, and a declared-but-unused `zod` dependency. Weight is another concern: 868 of 1,054 component files are client components, with 25 client files over 2,000 lines (largest 6,458).

Headline counts:

| Measure | Result | Pattern / source |
| --- | --- | --- |
| Files in `src/components/ui/` | 30 (24 `.tsx`, 6 `.ts`) | directory listing |
| Pages (outside `app/dev`) | 516 (37 pure redirects, 479 real) | `page.tsx` count; redirect = under 45 lines, `redirect(`, no component tags |
| Pages reaching a hero/shell component (`AdminPageHero`/`AdminHeroFrame`/`EmployeePortalPageShell`/`PremiumHero`) | 256 directly, +151 via one import, +23 via two = 430 of 516 (83%); 76 of the other 86 are redirects or auth/legal pages | import-graph walk, depth 2 |
| Files containing a raw `<table` | 236 files, 383 tags | `/<table[\s>]/` |
| Raw `<table` files with no shared shell | 157 | no `AdminTableShell`/`PortalDesktopTable`/`CrmTable`/`RgTable`/sortable-table in the file |
| Form-kit adoption | 377 files import `form-kit` or `form-tokens` (38 + 367); 461 files contain a raw `<input`/`<select`/`<textarea`; 336 of those also import the kit; 125 do not | `ui/form-kit`, `ui/form-tokens` imports |
| `loading.tsx` | 191 files; 502 of 516 pages sit under one (189 in their own folder) | file list + ancestor walk |
| `error.tsx` | 10 files + `app/global-error.tsx`; all 516 pages sit under `app/error.tsx` | file list |
| `not-found.tsx` | 0 | file list |
| `"use client"` | 881 of 1,783 `.tsx` (49%); `src/components` 868 of 1,054 (82%); `app/` 13 of 727 | `/^\s*["']use client["']/m` |
| `next/dynamic` | 26 files; 18 `ssr:false` | |

## A. The primitive layer — `src/components/ui/`

Importers counted as files containing `components/ui/<name>"`.

| File | What it is | Lines | Files importing |
| --- | --- | --- | --- |
| `badge.tsx` | The one badge device, five meaning-tones from `--phx-*` tokens | 90 | 68 |
| `brand-tokens.ts` | WhatsApp button class tokens | 67 | 7 |
| `button.tsx` | shadcn `cva` button: default/outline/secondary/ghost/destructive/link; sizes xs h-6, sm h-7, default, lg h-9, icon sizes | 68 | 141 |
| `card.tsx` | `Card` div (`rounded-xl border bg-card p-5 shadow-sm`, squared by tokens) | 19 | 126 |
| `choice-group.tsx` | Segmented choice | 68 | 7 |
| `count-up.tsx` | Animated number (countup.js) | 89 | 5 |
| `export-xlsx-button.tsx` | Shared export button | 95 | 25 |
| `form-kit.tsx` | ADR wizard shell: `FieldLabel`, `FormField`, `FormGrid`, `FormBlock`, `FormError`, `FormActions`, `FormProgress`, `FormWizard`, `CheckTile`, `RatingScale` | 697 | 38 |
| `form-tokens.ts` | Field, label, hint, message, button, panel class strings | 177 | 367 |
| `grouped-combobox.tsx` | Grouped combobox | 629 | 3 |
| `input.tsx` | shadcn `Input` | 17 | 61 |
| `loading-state.tsx` | `LoadingSpinner`, `PageLoadingState`, `AppRouteLoadingState` | 127 | 85 |
| `matrix-scroller.tsx` | The closing-matrix scroll exception | 23 | 2 |
| `motion.tsx` | framer-motion wrappers | 119 | 1 |
| `multi-select-filter.tsx` | Multi-select filter | 221 | 11 |
| `page-transition.tsx` | Route transition | 14 | 3 |
| `pagination-controls.tsx` | Pager | 54 | 6 |
| `photo-rotation.ts` | Photo rotation helper | 57 | 1 |
| `premium-hero.tsx` | Dark hero | 64 | 12 |
| `premium-tooltip.tsx` | Tooltip | 86 | 1 |
| `route-error-state.tsx` | Error-boundary body | 129 | 10 |
| `searchable-select.tsx` | Searchable select | 587 | 106 |
| `sortable-table.tsx` | Sort header + body helpers | 197 | 20 |
| `surface-context.ts` | Surface context | 14 | 1 |
| `switch.tsx` | Switch | 33 | 17 |
| `table-row-detail.tsx` | Joined row panel (`TableRowDetail`) | 54 | 30 |
| `use-dialog-a11y.ts` | Focus trap + Escape + return-focus hook | 99 | 21 |
| `use-sortable-table.ts` | Sort hook | 174 | 9 |
| `workspace-error-boundary.tsx` | Error boundary (class) | 131 | 21 |
| `zoomable-photo.tsx` | Zoomable photo | 484 | 26 |

**What is missing from the layer** (no file for it, so every module rebuilds it): a dialog/modal/sheet, a confirmation dialog, a data table, an empty state, a toast helper, a date picker, a tab bar, a tooltip other than `premium-tooltip` (1 importer), a select (only `searchable-select`; native `<select>` is in 160 files). `radix-ui` is imported in one place and only for `Slot` (`button.tsx`); no Radix Dialog, Popover, Tabs or Select is used anywhere.

**Overlaps found** (counts are the pattern's result):

| Concern | Variants | Counts |
| --- | --- | --- |
| Modal / dialog / sheet / drawer | hand-built `fixed inset-0` overlays; per-module `*Modal`/`*Dialog`/`*Sheet`/`*Drawer` components; `createPortal` | 62 such component definitions; 59 files with `fixed inset-0`; 52 `role="dialog"` sites; 45 `aria-modal`; 29 files use `createPortal`; only 21 files import `useDialogA11y` |
| Button | shadcn `buttonVariants` (141 files) and `phxButton*ClassName` tokens in `form-tokens.ts` (primary, accent, ghost, approve, danger, dense variants, add-block) and per-module `*Button` components | 39 `*Button` component definitions outside `ui/` |
| Badge | `ui/badge` (68 files), `StatusBadge` (11 files, several local copies e.g. `access-control-manager.tsx`, `deductions-workspace.tsx`, `role-coverage-audit.tsx`), `*Badge/*Chip/*Pill` components, hand-rolled spans | 171 Badge/Chip/Pill component definitions; 97 files with a hand-rolled `px-2 py-0.5 font-semibold` span |
| Table | `AdminTableShell` (79 files), `PortalDesktopTable` (77), `CrmTable` (44), `RgTable` (1), raw `<table` (157 files with no shell), sortable-table (20 + hook 9) | 142 `*Table` component definitions |
| Select | native `<select>` 160 files, `SearchableSelect` 110, `MultiSelectFilter` 15, `ChoiceGroup` 8, `GroupedCombobox` 3 | |
| Date / period input | native `type="date"` 83 files, `month` 11, `time` 14, `datetime-local` 3; four bespoke pickers | `kpis-period-picker.tsx`, `plan-week-picker.tsx`, `rep-kpi-month-picker.tsx`, `interview-calendar/month-picker.tsx` |
| Toast / notice | `sonner` (`<Toaster>` at `app/layout.tsx:163`; 33 `toast(` calls in 7 files), `recruitment/workspace/undo-toast.tsx`, inline banners | `role="alert"` 68 files, `role="status"` 60, `aria-live` 28; `setNotice(`/`setMessage(`/`setStatusMessage` in 105 files; `setError(` in 307 |
| Card / panel | `ui/card`, admin depth tokens, portal panel classes | 431 `*Card`/`*Panel` component definitions |
| Empty state | see E | |

## B. Page anatomy

- **Admin pages:** `AdminPageHero` (188 files), `AdminHeroFrame`, `AdminSectionHeader` (27), `AdminStatCard` (34), `AdminCallout` (116), `AdminTableShell` (79), all in `src/components/admin/admin-design-system.tsx` (409 lines). `PremiumHero` (`ui/premium-hero.tsx`) is a second dark hero (21 mentions). `PageContainer` (`layout/page-container.tsx`) has 15 users.
- **Portal pages:** `EmployeePortalPageShell` (161 files, `employee-portal/enterprise-shell.tsx:118`), `PortalSection` (37), `PortalToolbar`/`PortalFilterBar`/`PortalMetricCard`/`PortalEmptyState` (`portal-primitives.tsx`).
- **Adoption across the 516 pages:** 256 import a hero/shell directly, 151 through one component import, 23 through two (import-graph walk, depth 2). Of the 86 that never reach one, 37 are pure redirects and 6 are public/legal/auth pages (`app/privacy`, `app/terms`, `app/password-reset`, `app/password-setup/[token]`, `app/whatsapp-connect`, `app/marketing-requests`); the remainder are admin detail pages such as `app/(admin)/customer-360/accounts/[hubId]/page.tsx` and `app/(admin)/customer-360/doctors/[hubId]/page.tsx`. Hand-built headers therefore exist but are the exception. Pages with a direct `<h1`: 59 (heading usually lives inside the workspace component: `<h1` appears in 119 files).
- **Breadcrumbs: none.** No component named for one; no `aria-label="Breadcrumb"`; a file search for `breadcrumb` returns only `src/lib/observability/sentry-client.ts` (Sentry breadcrumbs).
- **Back links:** ad hoc — `ArrowLeft`/"Back to"/`aria-label="Back"` appears in 95 files; the shared `BackToPreviousPage` (`src/components/crm/back-to-previous-page.tsx`) has 6 users.
- **Titles and metadata:** only 14 of 516 pages export `metadata`/`generateMetadata` — `admin/needs-you`, `employee-portals/coaching`, `employee-portals/field-crm/[module]`, and the public pages (`join`, `login`, `password-reset`, `privacy`, `terms`, three `print/*`, three `share/*`). `app/layout.tsx:70` sets the base title. Authenticated screens get their tab title client-side from `DocumentTitleSync` (`src/components/layout/document-title-sync.tsx`, mounted in `app/(admin)/layout.tsx` and the portal server shell, fed by `src/lib/navigation/module-title.ts`), so the title is correct only after hydration. Layout files: 6 (`app/layout.tsx`, `app/(admin)/layout.tsx`, `app/employee-portals/layout.tsx`, two `field-crm` layouts, one direct-orders desk layout).

## C. Tables and lists

**Distinct implementations:** (1) raw `<table>` in 236 files / 383 tags — the dominant form; (2) `AdminTableShell`; (3) `PortalDesktopTable` + `PortalResponsiveDataList` (75 files) + `portalStackingTable*` classes; (4) `CrmTable` + `CrmCardsOnPhone` (47 files) in `phoenix-crm/ui.tsx`; (5) `RgTable` in `resignations/resignations-ui.tsx`; (6) `sortable-table` + `use-sortable-table` (20 / 9 files); (7) `@tanstack/react-virtual` in one file (`employee-portal/plans-workspace.tsx`). There is no `ui/table.tsx`. `TableRowDetail` (30 files) is shared, as the owner rule requires.

**Bespoke `<table` by top-level folder (tag count):** `src/components/sales` 46, `admin` 29, `crm` 19, `employee-portal` 17, `recruitment` 13, `marketing-requests` 10, `app/(admin)` 10, `attendance` 7, `coaching` 6, `direct-orders` 6, `outstation` 5, `probation` 5, `devices` 4, `vacation` 4.

**Shared vs rebuilt:**

| Capability | Shared | Rebuilt per module |
| --- | --- | --- |
| Column sizing | `table-fixed` in 253 files and `<colgroup>` in 285 files (the counts exceed the raw-table file count because the shared shells emit tables too) | each table lists its own columns |
| Sorting | `ui/sortable-table` + hook: 20 / 9 files | own `setSort…(` state in 19 files |
| Pagination | `ui/pagination-controls` 6 files, `PortalPagination` | `setPage(`/`setPageIndex(` in 22 files |
| Search | none | `placeholder="Search…"` in 96 files |
| Filter bar | `PortalFilterBar`, `PortalToolbar`, `MultiSelectFilter` | 26 differently named `*Filters`/`*FilterBar`/`*Toolbar` components |
| Empty state | `PortalEmptyState` (120 files), `EmployeePortalEmptyState` | see E |
| Phone card fallback | `PortalResponsiveDataList` 75, `CrmCardsOnPhone` 47 | `md:hidden` appears in 160 files and `hidden md:block/table` in 114, i.e. hand-built pairs |
| Export | `ExportXlsxButton` 25 files | |

**Conformance with the locked rule** (against the ratchet, not as new discoveries). `tests/table-structure-ratchet.test.ts` carries `BASELINE = { noColgroup: 69, noPhoneLayout: 19, minWidth: 19, notFixed: 21 }` with a named ALLOWED list (closing matrix, CRM master, Payroll Copilot sheet and others). `tests/fits-the-screen-ratchet.test.ts` carries `BASELINE = 205` for class strings granting sideways scroll; my looser line count of `overflow-x/auto/scroll` class strings in `app/` + `src/components` returned 144, consistent with a counted and falling baseline. My own co-occurrence heuristic found 78 files with `overflow-x-auto` and 70 of them with a `min-w-` token in the same file; that is an upper bound, because the ratchet's per-tag test is stricter. Worst by count: `admin/sidebar-layout-editor.tsx` (4), then `needs-you-board.tsx`, `business-review/rollups.client.tsx`, `double-visit-focus-section.tsx`, `plans-workspace.tsx`, `hr-calendar.tsx`, `calculator-widget.tsx`, `org-chart.tsx` (2 each). All of this is inside accepted baselines; no finding is raised.

## D. Forms

- **Kit adoption.** `form-tokens` is imported by 367 files, `form-kit` by 38 (admin 5, recruitment 5, coaching 3, employee-portal 3 and 15 other modules with 1–2). 461 files contain a raw control (1,652 tags). 125 of them import neither file. Folder split of raw controls in files without the imports: `phoenix-crm` 102, `offers` 62, `employee-portal` 23, `admin` 17, `hiring-pack` 16, `recruitment` 16, `sales` 11. `phoenix-crm/ui.tsx` imports `phxFieldClassName` and wraps it (`ui.tsx:23-30`), which explains most of the 102; `offers` and `hiring-pack` are document designers with their own identity; the pin that matters is `tests/form-design-system.test.ts` `SELF_SKINNED_CAP = 0` (line 281), which refuses a control painting its own box. Largest non-importing files: `offers/joining-form-page.tsx` (17 controls), `offers/offer-composer.tsx` (16), `offers/offer-job-titles.tsx` (13), `employee-portal/contact-list-workspace.tsx` (12).
- **Validation approach.** `zod` is declared (`package.json:196`, `^4.6.7`) but **no file in `src/` or `app/` imports it** (the only match for "zod" is a comment in the generated `src/lib/sales/closing-engine-template-generated.ts`). No `react-hook-form` or `formik`. Server validation is hand-written: 103 of 1,256 API routes contain a `typeof … === "string"`-style body check, plus 30 `src/lib` files named `*validat*`/`*schema*`/`*parse-input*`; client validation is `setError("Please/Enter/Select …")` strings in 43 files. So the model is "hand-rolled on both sides, no shared schema".
- **Error placement.** The kit gives one placement: `phxFieldMessageClassName = "mt-1 block text-xs font-bold text-rose-700"` (`form-tokens.ts`), `FormError`, `FormField`; `phxFieldInvalidClassName` exists. Programmatic association is thin: `aria-invalid` in 7 files, `aria-describedby` in 6, `aria-errormessage` 0.
- **Required marking.** `phxRequiredMarkClassName` (`ml-0.5 text-rose-600`) is the kit's mark; the HTML `required` attribute appears in 146 files; `aria-required` 0.
- **Submit state and double-submit.** Disabled-while-busy is the norm: `disabled={…busy|saving|submitting|loading|pending…}` in 403 files; `useTransition` 43; `useActionState`/`useFormStatus` 0 (forms are client-fetch based; `<form` in 49 files, `onSubmit` in 53).
- **Unsaved-changes handling.** `beforeunload` in 6 files; the word "unsaved" appears in 40 files; `isDirty`/`dirty` in 25. Most wizards and editors have no leave-page guard (UNVERIFIED which; check any long wizard, e.g. `/employee-portals/outstation` new request, by editing then navigating away).

## E. Feedback states

- **Loading.** 191 `loading.tsx` (`app/employee-portals` 161, `app/(admin)` 25, 4 other roots, 3 under `src/components`); 502 of 516 pages sit under one. The 14 pages with none are public: `app/page.tsx`, `app/login`, `app/join/[token]`, `app/marketing-requests` (2), `app/password-reset`, `app/terms`, `app/whatsapp-connect`, three `app/print/*`, three `app/share/*`. Mechanism: spinner-led `PageLoadingState`/`AppRouteLoadingState` (`ui/loading-state.tsx`), `PortalSkeleton` (5 files). `animate-spin` appears in 232 files versus `animate-pulse` skeletons in 52, so spinners outnumber skeletons about four to one.
- **Error boundaries.** `error.tsx` ×10 (`app`, `(admin)`, `(admin)/admin`, `attendance`, `leave-management`, `payroll`, `sales`, `employee-portals`, `employee/outstation/new`, `payslips`) + `app/global-error.tsx` (48 lines; its own `<html>`, so `globals.css` does not load). `RouteErrorState` (10 files), `WorkspaceErrorBoundary` (21 files), `reporting-error-boundary.tsx`. All 516 pages sit under `app/error.tsx` (33 lines).
- **Not found.** No `not-found.tsx` anywhere: an unknown route or `notFound()` call shows Next's default 404, outside the product's look.
- **Empty states.** No shared component for admin. Portal has `PortalEmptyState` (120 files) and `EmployeePortalEmptyState`. At least 30 module-local empty functions exist (`Empty`, `EmptyState`, `EmptyStateCard`, `KpiEmptyState`, `RgEmpty`, `CrmEmpty`, `TaEmpty`, `RecruitmentEmptyState`, `EmptyNote` ×3, …); 448 files contain a hand-typed "No … found/yet/available" string.
- **Toasts.** `sonner` at `app/layout.tsx:163` (`closeButton position="top-right" richColors theme="light"`); `app/globals.css:1323-1324` squares `[data-sonner-toast]`, so it conforms. Only 7 files call it; the rest of the app reports via inline state.
- **Destructive confirmation.** Shared-ish: `DeductionsConfirmDialog` (`admin/deductions-confirm-dialog.tsx`) and `marketing-request-decision-confirmation.tsx` are the only two confirm components. Ad hoc: `window.confirm(` in 39 files, 58 call sites (worst: `hiring-pack/paper-editor.tsx` 6, `offers/offer-composer.tsx` 5, `recruitment/recruitment-workspace.tsx` 5, `payroll/payroll-dashboard.tsx` 3 at lines 3446, 3486, 3529 — payroll). State-driven confirm (`setConfirm`/`confirmOpen`/`confirmDelete`) in 38 files. `alert(` in 3 files, 10 sites (`admin/email-body-editor.tsx`, `sales/uploaded-sheets-panel.tsx`, `sales/weekly/weekly-upload-workspace.tsx`).

## F. Accessibility

**Sample recorded.** 38 component files across 30 modules (every module's middle-sorted file with a control, plus a second file for modules with more than 6): `action-center/actions-workspace`, `admin/notification-role-recipients-center`, `admin/activity-control-dashboard`, `approvals-hub/history-list`, `approvals-hub/bulk-decision-bar`, `attendance/employee-day-report`, `attendance/attendance-policies-manager`, `auth/password-reset-request-page`, `automated-payroll/held-entered-panel`, `business-cards/business-cards-manager`, `business-review/portal-review.client`, `coaching/employee-coaching-list-impl`, `coaching/coaching-import-workspace`, `company-activity-report/company-activity-report-table`, `contracts/manager-recommendation-panel`, `conversations/record-conversation-thread`, `crm/kpis-doctor-filter-bar`, `crm/crm-account-setup-panel`, `crm-integrity/integrity-settle`, `customer-360/pharmacy-match-queue`, `customer-identity/customer-links-workspace`, `customer-pharmacy-mapping/customer-pharmacy-mapping-workspace`, `cv/cv-database-manager`, `deductions/dispute-pictures`, `devices/headwind-server-settings`, `devices/headwind-enrollment`, `direct-orders/distributor-customer-picker`, `direct-orders/attach-direct-order-invoice`, `disputes/dispute-conversation`, `double-visit-analytics/double-visit-data-integrity-workspace`, `double-visit-report/double-visit-report-workspace`, `early-birds/early-birds-period-switcher`, `employee-360/period-filter`, `employee-portal/marketing-request-drafts`, `employee-portal/attendance-overview`, `employees/employee-management`, `field-absence/field-absence-calendar`, `field-activity/field-activity-view`.

**Honest limit of the sample.** My automated "label association" count over the sample (49 of 118 controls with no evident label) was **discarded**: reading three of the flagged files showed the controls are labelled by an enclosing `<label>` far above the control (`double-visit-report-workspace.tsx:130,198,207`) or by an `sr-only` label with `htmlFor` (`cv/cv-database-manager.tsx:532-535`). Label coverage needs a browser accessibility scan; it is UNVERIFIED. Whole-tree facts instead: `<label` 1,129 tags in 338 files, `htmlFor` in 146 files, `aria-label` 996 sites in 350 files, `aria-labelledby` 32 files, `sr-only` 88 files.

Findings from the whole tree:
- **Dialogs.** The hook `useDialogA11y` (focus trap, Escape, return focus, body-scroll lock) is correct and documented, but only 21 files use it. 8 files declare `role="dialog"` without the hook, `aria-modal` or radix: `admin/ceo-hidden-note.tsx:47`, `coaching/employee-coaching-list-impl.tsx`, `employee-portal/employee-portal-layout.tsx:964`, `employee-portal/recruitment-candidates-portal.tsx`, `layout/calculator-widget.tsx:368`, `layout/nav-row-add-button.tsx`, `layout/nav-tab-menu.tsx:95`, `recruitment/workspace/candidate-table.tsx` (a popover or menu may legitimately not need the full trap; UNVERIFIED per file). 15 files draw `fixed inset-0` with no `role="dialog"` (some are navigation drawers, e.g. `layout/sidebar.tsx`, `layout/topbar.tsx`).
- **Clickable non-controls.** `<div|span|li|td|tr … onClick=` in 34 files, 60 sites; only 3 files also carry `role=`/`tabIndex` in the same tag. Top: `employees/employee-management.tsx` (5), `marketing-requests/marketing-coverage-report-workspace.tsx` (5), `sales/sos-dashboard-impl.tsx` (5), `action-center/action-center-hub.tsx` (4).
- **Icon-only buttons.** Pattern `<button …><Icon /></button>` with no `aria-label`/`title`/`sr-only`: 7 of 67 (`marketing-requests/bulk-upload-panel.tsx`, `outstation/admin-manager-expense-modal.tsx`, `outstation/places-autocomplete-input.tsx`, `sales/monthly-sales-wizard.tsx`, `sales/sales-performance-page.tsx`, `sales/weekly/weekly-scope-manager.tsx`). Single-line pattern only, so a lower bound.
- **Custom controls.** `role="tablist"` 36 files, `role="tab"` 36, `aria-selected` 42, `aria-expanded` 89, `aria-pressed` 98, `aria-current` 32, switch/`aria-checked` 15; `role="button"` 5. `<th scope=` in 73 of 321 `<th` files; `<caption` 3.
- **Focus.** `outline-none` in 135 files, `focus-visible:`/`focus:ring` styling in 131; `ui/button.tsx` carries a focus ring. Whether any control loses its focus indicator is UNVERIFIED (tab through `/admin/access`).
- **Colour-only status.** Status colour classes `text-(emerald|rose|red|green)-(600|700)` appear in 490 files; whether each pairs with a text label is UNVERIFIED. The badge file documents its tones with contrast ratios (4.89–5.94:1), which is positive.
- **Language and direction.** `app/layout.tsx` sets `<html lang="en">`. `dir=` in 269 files (mostly `dir={…}` on document designers); `lang="ar"`/`lang={` in 4; logical-property utilities (`ms-`, `me-`, `ps-`, `pe-`) in 3 files and `rtl:` in 2. Arabic literals in components: 1,600 characters in 45 files, 1,325 of them in `offers` and `hiring-pack` (documents). The UI is English-only by owner rule, so this is not a finding.
- **Headings.** `<h1` 119 files, `<h2` 262, `<h3` 178, `<h4` 21; order not checked per page (UNVERIFIED). **No skip link** (0 matches).
- **Motion.** `prefers-reduced-motion`/`motion-reduce`/`useReducedMotion` in 16 files.
- **Images.** 60 `<img` and 13 `<Image` tags against 125 `alt=`.

## G. Phone width

- **How responsive behaviour is achieved:** Tailwind breakpoint classes (`sm:` 3,096 uses, `md:` 1,312, `lg:` 942, `xl:` 482, `2xl:` 28), container queries (`@container` 93, `@sm|md|lg|xl:` 41), hand-built card/table pairs (`md:hidden` 160 files) and the two shared card helpers (`PortalResponsiveDataList` 75 files, `CrmCardsOnPhone` 47). **No `useIsMobile`-style hook** exists; `matchMedia(` appears in 3 files and `window.innerWidth` in 5. 790 of 1,783 `.tsx` files use any responsive prefix. Separate-component strategy: the portal bottom nav (`employee-portal-bottom-nav.tsx`, `portal-bottom-nav-widgets.tsx`) and `phoenix-crm-app.tsx`.
- **Safe area.** `app/layout.tsx:90` documents `viewport-fit=cover`; `safe-area`/`env(safe-area-inset` used in 14 files (portal bottom nav, `approvals-hub/decision-actions.tsx`, `phoenix-crm-app.tsx`, `plans-workspace.tsx`, `company-calendar.tsx`, `make-it-happen-planner.tsx`, `reps-list-tables.tsx` …). Fixed bottom bars: 7 files (`direct-orders-workspace.tsx`, `employee-portal-bottom-nav.tsx`, `employee-portal-layout.tsx`, `portal-bottom-nav-widgets.tsx`, `outstation-requests-admin.tsx`, `recruitment-workspace.tsx`, `undo-toast.tsx`). Viewport units: `h-screen`/`100vh` 92 uses versus `dvh`/`svh` 16.
- **Camera, location, file upload.** `type="file"` 75 files, `capture=` 9, `getUserMedia` 7, `geolocation` 9. Camera/location flows are concentrated in the CRM and marketing-validation components. Phone behaviour is UNVERIFIED: check `/employee-portals/phoenix-crm` (day start, place check-in) and `/employee-portals/marketing-requests` validation at 375 px.
- **Touch targets.** Height classes: `h-6` 109, `h-7` 150, `h-8` 317, `h-9` 504, `h-10` 360, `h-11` 176, `h-12` 83; `min-h-[44` 24, `min-h-11` 80. The shared button's largest size is `h-9` (36 px) and its default is smaller than 44 px. The owner exempted `h-8`/`h-9` form-control geometry on 2026-10-06 (`tests/form-design-system.test.ts`, comment near line 182), so that range is not a finding; the sub-`h-8` range (259 uses) is raised as a Low UNVERIFIED observation.
- **Page classification (heuristic).** For each of 479 real pages I walked the import graph three levels into `src/components` and tested for a table, a phone layout (`PortalResponsiveDataList`, `CrmCardsOnPhone`, `CrmCard`, `md:hidden`/`hidden md:block`, `@container`) and plain responsive utilities. Result: **312 table + phone layout, 35 cards/container, 97 responsive utilities only, 18 table with no phone layout evident, 17 no evident treatment.** This is a graph reachability test (a phone class anywhere in the closure counts), so the two small groups are the ones worth a browser look.

  40-page sample (every 12th real page, offset 3), class: `admin/activity-control` T+P, `admin/approvals-hub` **table, no phone layout evident**, `admin/company-calendar` cards, `admin/dev-preview` util, `admin/direct-orders/(desks)/validations` T+P, `admin/email-control-center` util, `admin/field-crm` T+P, `admin/field-workforce-compliance` T+P, `admin/market-awareness` T+P, `admin/marketing-requests/finance-ageing` T+P, `admin/marketing-roi-report` T+P, `admin/notifications/telegram/templates` util, `admin/payroll-management` util, `admin/phoenix-crm/master-list` T+P, `admin/probation-tools` util, `admin/screening-questions` cards, `admin/view-as-seat` cards, `attendance/holiday-calendar` **table, no phone layout evident**, `coaching/skills-survey/[hrId]` cards, `cv-lookup` T+P, `hiring-pack` T+P, `new-hire-mailboxes` T+P, `recruitment/cv-lifecycle-sheet` T+P, `recruitment/whatsapp-applicants` T+P, `sales/customer-mapping` T+P, `sales/normalizer` T+P, `sales/weekly/distributor-editor` util, `workspace/fingerprint-report` T+P, `workspace/private-calendar` T+P, `employee-portals/approvals/vacation` util, `employee-portals/coaching-skills-survey/[hrId]` cards, `employee-portals/direct-orders/[id]` T+P, `employee-portals/employee-360` T+P, `employee-portals/field-crm` T+P, `employee-portals/kpis/frequency` T+P, `employee-portals/marketing-requests/control` T+P, `employee-portals/milestones` T+P, `employee-portals/place-checks` T+P, `employee-portals/recruitment` T+P, `employee-portals/spotlight` cards. Totals in the sample: 27 T+P, 7 cards, 6 util, 2 table-no-phone-layout, 0 none.

  Pages to measure in a browser at 375 px (`scrollWidth > clientWidth` on `main`): `/admin/approvals-hub`, `/attendance/holiday-calendar`, `/admin/finance-command-center`, `/admin/workflow-control`, `/admin/ceo-email`, `/admin/sato-email`, `/admin/email-templates`, `/admin/data-backup`, `/probation/cases/[caseId]`, `/employee-portals/approvals-hub`, plus the 17 "no evident treatment" pages including `/admin/action-center`, `/admin/phoenix-crm`, `/admin/outstation/requests`, `/sales/monthly-dashboard`, `/sales/vs-target`, `/sales/weekly/dashboard`, `/employee-portals/actions` (the closing matrix exception applies where it is the matrix).

## H. Design tokens and theming

- **Files.** `src/styles/tokens.css` (390 lines), `app/globals.css` (2,248), `src/styles/shadcn-tailwind.css` (647); `tailwind.config.ts`; `src/components/admin/admin-design-tokens.ts`. Every radius token resolves to 0 (`tokens.css:167-169`); the `.admin-shell`/`.employee-portal-shell` `[class*="rounded"]` sweeps are in `globals.css`.
- **Token coverage.** `bg|text|border-phx-*` token classes: 13,641 uses in 773 files; `text-phx-xs|sm|md|2xs|3xs` are the type-scale tokens (3,232 / 2,475 / 494 / 784 / 128 uses). Against that, raw Tailwind palette utilities (`bg|text|border-(slate|orange|amber|rose|emerald|…)-NNN`): 36,130 uses (slate 22,939; orange 4,139; amber 2,838; rose 2,270; emerald 2,033; sky 720; red 520; violet 239). Hex literals `#RRGGBB` in `src/components` + `app`: 2,606 occurrences in 273 files (`sales` 697, `employee-portal` 323, `layout` 215, `admin` 208, `outstation` 163, `offers` 156, `phoenix-signature-card` 86, `coaching` 85, `payroll` 63; worst `offers/joining-form-page.tsx` 142, `employee-portal-dashboard.tsx` 92, `weekly-dashboard-view-impl.tsx` 66). Arbitrary-value colour classes (`bg|text|border|from|to|via|ring-[#…]`): 1,576 in 201 files. Arbitrary `bg-[` 750, `text-[` 2,074, `border-[` 409, `w-[` 2,526, `h-[` 459. `offers`, `phoenix-signature-card` and the payroll look are owner exemptions (offer letter, identity card, payroll Phoenix look), so part of this is accepted; no ratchet counts the rest.
- **Typography.** 1,536 `text-[Npx]` arbitrary sizes across 34 distinct values (8, 8.5, 9, 9.5, 10 … 84 px), versus Tailwind defaults (`text-xs` 5,025, `text-sm` 4,249) and the `text-phx-*` tokens. Of these, 66 are under 10 px (23 files), 228 are 10–10.5 px and 554 are 11–11.5 px. Heaviest: `recruitment` 485, `devices` 266, `hr` 113, `production-planning` 88, `milestones` 79.
- **Dark mode.** Infrastructure is present — `.dark` blocks in `tokens.css:325` and `globals.css:246`, `@custom-variant dark` (`globals.css:7`), `ThemeProvider` (`layout/theme-provider.tsx`, class on `<html>`, `localStorage` key `phoenix-theme`) — but the only caller of `setTheme(` outside the provider is `offers/offer-template-designer.tsx`, `useTheme(` has one consumer, and `dark:` variants appear 49 times in 10 files. I found no visible theme toggle in the shells (UNVERIFIED: check topbar at any width). Treat dark mode as latent, not shipped; the owner look is flat light.

## I. Language and wording

- **Date/number formatting.** `toLocaleString` 509 uses in 166 component/app files, `toLocaleDateString` 59 in 38 files, `toLocaleTimeString` 8, `Intl.NumberFormat` 108 and `Intl.DateTimeFormat` 345 across `src/`+`app/`. Shared helpers: `src/lib/format/cairo-datetime.ts` (282 lines), `cairo-zone.ts`, `date-only.ts`, `stable-currency.ts`, `code-label.ts`, and `src/lib/i18n/format.ts` (242); 220 component files import `@/lib/format/…` and 98 import `@/lib/i18n`. Despite that, 128 component files define their own formatter (names: `formatDate` ×48, `formatDateTime` ×11, `formatNumber` ×11, `formatEgp` ×8, `formatMoney` ×7, `formatPercent` ×6). Of 555 `toLocale*String(` calls only 41 pass a `timeZone`; most are number formatting where a zone is irrelevant. The Cairo-time rule is pinned by `tests/instant-format-timezone-ratchet.test.ts` (`BASELINE = 7`, unzoned Intl instants), which is the accepted count.
- **Action labels** (JSX text immediately after `>`): Cancel 164, Save 89, Back 87, Remove 46, Send 43, Close 37, Apply 36, Reject 33, Approve 29, Delete 25, Confirm 23, Submit 10, Decline 7, Update 7, Save changes 2, Go back 1. Pairs that vary without a pattern: Remove 46 / Delete 25, Reject 33 / Decline 7, Save 89 / Submit 10 / Confirm 23.
- **Raw codes or IDs.** `humanizeCode`/`codeOrWords` is used in 42 files; a regex for `{…hr_id|employeeId|requestId|uuid}` rendered as text matched 15 files (not verified as user-visible; UNVERIFIED). The owner rule is already pinned by tests for tables.
- **Arabic/English mixing and localisation.** No i18n library (0 imports of `next-intl`/`i18next`/`react-intl`); every UI string is a literal English string; Arabic appears only as data and in documents (see F). This matches the owner rule "Reply in English always"; not a defect.

## J. Client/server boundary and weight

- **`"use client"` by folder (client of total `.tsx`):** `app/(admin)` 6/371, `app/employee-portals` 2/327 (pages are server components); `src/components/phoenix-crm` 113/121, `recruitment` 100/107, `employee-portal` 74/98, `sales` 86/88, `admin` 63/78, `outstation` 62/70, `crm` 22/46, `direct-orders` 32/35, `marketing-requests` 27/32, `layout` 22/27, `ui` 16/24, `approvals-hub` 11/28, `coaching` 17/21, `payroll` 7/15, `hr` 7/14.
- **25 largest client components (lines):** `recruitment/recruitment-workspace.tsx` 6,458; `employees/employee-management.tsx` 4,788; `employee-portal/plans-workspace.tsx` 4,412; `employee-portal/marketing-validation-workspace.tsx` 4,315; `payroll/payroll-dashboard.tsx` 4,077; `employee-portal/employee-portal-dashboard.tsx` 3,850; `production-planning/production-planning-workspace.tsx` 3,560; `employee-portal/marketing-request-drafts.tsx` 3,454; `admin/deductions-workspace.tsx` 3,298; `hiring-pack/hiring-pack-manager.tsx` 3,224; `hiring-pack/paper-editor.tsx` 3,117; `outstation/mobile-outstation-wizard.tsx` 2,831; `field-workforce-compliance/field-workforce-compliance-workspace.tsx` 2,627; `employee-portal/personal-expense-workload-dashboard.tsx` 2,593; `employee-portal/employee-portal-layout.tsx` 2,585; `vacation/vacation-report.tsx` 2,491; `phoenix-crm/manager-plan-board.tsx` 2,425; `phoenix-crm/reports-tab.tsx` 2,389; `offers/offer-composer.tsx` 2,308; `phoenix-crm/list-screens.tsx` 2,305; `crm/reps-list-tables.tsx` 2,287; `sales/weekly/weekly-upload-workspace.tsx` 2,281; `employee-portal/private-calendar.tsx` 2,192; `sales/make-it-happen/make-it-happen-planner.tsx` 2,147; `admin/access-control-manager.tsx` 2,088.
- **`next/dynamic`:** 26 files (charts, dashboards, `phoenix-crm-app.tsx`, `identity-card.tsx`, expense charts, payroll and sales dashboards); `ssr:false` 18; no `React.lazy`.
- **Heavy libraries in client files.** `recharts` is statically imported by 21 client files, mostly `*-impl.tsx` / `charts/*` files that are loaded through the `dynamic` wrappers above (`charts/safe-responsive-container.tsx`, `coaching/*-card.tsx`); `exceljs` static in 2 client files (`cv/cv-database-manager.tsx`, `employee-portal/medical-rep-expenses.tsx`) — dynamic `import()` also appears in those plus `outstation/expense-report.tsx`; `pdfjs-dist` static in 4 (`business-cards/employee-business-card.tsx`, `hiring-pack/template-studio.tsx`, `recruitment/cv-preview-modal.tsx`, `recruitment/whatsapp-application-print.tsx`) with dynamic imports in 3; `docx-preview` (`cv-preview-modal.tsx`), `html-to-image` (`organogram/org-chart.tsx`), `heic-to` (`offers/joining-form-page.tsx`) are each one file; `framer-motion` one file (`ui/motion.tsx`); `@dnd-kit` 4 files (`layout/sidebar.tsx`, `layout/horizontal-nav-rows.tsx` — in the shell on every page); `lucide-react` 564 client files / 786 total. `tesseract.js`, `mammoth`, `pdf-lib`, `jszip` are not imported by client files. Whether the static ones land in the initial route bundle is UNVERIFIED (needs a bundle analysis).

## K. Proposed shared-pattern catalogue (design proposal, not a finding)

Each item is built from an existing component, never a new look. Adoption estimates are counts of files that already hand-build the pattern.

| Pattern | Build it from | Files that would adopt | Risk |
| --- | --- | --- | --- |
| Dialog / sheet shell | `useDialogA11y` (`ui/use-dialog-a11y.ts`) + the portalled body-level shape already used in 29 files; keep each modal's own content | ~60 (62 definitions, 59 `fixed inset-0` files) | Medium: square-edge ratchet (153 baseline) covers portalled dialogs; focus behaviour changes in 8 role-dialog files without the hook |
| Confirmation dialog | `DeductionsConfirmDialog` generalised (title, body, tone danger/approve via `phxButtonDangerClassName`/`phxButtonApproveClassName`) | 39 `window.confirm` files + 38 state-confirm files | Medium: payroll, deductions and recruitment paths; each call site's wording is a business message |
| Empty state | `PortalEmptyState` / `EmployeePortalEmptyState` (portal) and `AdminCallout` look (admin) | ~30 local functions + the 448 files with hand-typed "No …" text (use where a table or list is empty) | Low |
| Data table shell | `AdminTableShell` + `PortalDesktopTable` (already the two shells) folded behind one prop set, with `colgroup` required; `sortable-table`/`pagination-controls`/`TableRowDetail` as the parts | the 157 raw-`<table` files, `CrmTable` 44, `RgTable` 1 | High: tables are the fits-the-screen golden rule; ratchet `table-structure-ratchet.test.ts` would need its detector updated; the closing matrix keeps `MatrixScroller` |
| Phone card fallback | `PortalResponsiveDataList` and `CrmCardsOnPhone` unified | 160 files with `md:hidden` pairs, 75 + 47 helper users | Medium: card variants must not drop columns the desktop table shows (owner rule) |
| Filter bar | `PortalFilterBar` / `PortalToolbar` + `SearchableSelect` + `MultiSelectFilter` | 26 differently named filter components, 96 search inputs | Medium |
| Page shell / detail page | `AdminPageHero` + `EmployeePortalPageShell` already cover 83% of pages; add `BackToPreviousPage` and per-route `metadata` | 86 pages outside it, 95 ad hoc back-link files, 502 pages with no `generateMetadata` | Low |
| Approval panel | `ApprovalsHub` decision bar (`approvals-hub/decision-actions.tsx`, `bulk-decision-bar.tsx`) | approval screens in `marketing-requests`, `outstation`, `leave-management`, `deductions` (not counted) | Medium: each flow has its own authority rules |
| Loading / error / not-found | `PageLoadingState`, `RouteErrorState`, add `app/not-found.tsx` in the same look | 14 pages with no loading boundary; 0 → 1 not-found | Low |
| Schema validation | `zod` (already a dependency) behind the existing server validators in `src/lib/<domain>/` | the 103 API routes with manual body checks | Medium: validation messages are user-facing |

## 4. Findings

Common to every finding: **Confidence** is stated; recommended fixes keep the look identical; "Regression tests needed" names the test to add or extend.

### F-UXS-001 — No shared dialog primitive; about 60 hand-built overlays
Severity: High. Class: Architecture/UX. Confidence: VERIFIED (counts), UNVERIFIED (behaviour per dialog).
Files: `src/components/ui/use-dialog-a11y.ts`; `src/components/admin/ceo-hidden-note.tsx:47`; `src/components/layout/calculator-widget.tsx:368`; `src/components/layout/nav-tab-menu.tsx:95`; `src/components/employee-portal/employee-portal-layout.tsx:964`; `src/components/employees/employee-management.tsx` (5 `fixed inset-0`).
Description: `radix-ui` is imported only for `Slot`. Every modal is hand-built: 62 `*Modal/*Dialog/*Sheet/*Drawer` definitions, 59 files with `fixed inset-0`, 52 `role="dialog"` sites. The good a11y hook is used by 21 files; 8 files declare a dialog role without it, `aria-modal` or radix.
Evidence: counts above. Root cause: a hook exists but no component forces its use.
Business impact: inconsistent keyboard and screen-reader behaviour across screens (focus can escape; Escape may not close); every new modal is a fresh chance for a defect; square-edge exposure for portalled ones (ratchet 153).
Recommended fix: one `Dialog` shell in `ui/` that always applies `useDialogA11y`, then migrate the 8 gaps first.
Side effects: focus movement on open; scroll lock. Complexity: Medium. Acceptance: no `role="dialog"` outside the shell or a documented popover list. Tests: a ratchet like `tests/form-design-system.test.ts` counting `role="dialog"` outside `ui/`.

### F-UXS-002 — Destructive confirmation is browser `window.confirm`; one real confirm dialog exists
Severity: Medium. Class: UX. Confidence: VERIFIED.
Files: `src/components/payroll/payroll-dashboard.tsx:3446,3486,3529`; `src/components/hiring-pack/paper-editor.tsx:1104,1147,2326,2507,2582`; `src/components/offers/offer-composer.tsx` (5); `src/components/recruitment/recruitment-workspace.tsx` (5); contrast `src/components/admin/deductions-confirm-dialog.tsx`.
Description: 58 `window.confirm(` call sites in 39 files, plus 10 `alert(` sites in 3 files; 38 further files drive their own confirm state. The browser dialog is unstyled, cannot carry an amount or a name in the product's look, and is blocked in some embedded webviews.
Impact: payroll actions are confirmed by a native prompt. Fix: shared confirmation component from the deductions dialog. Complexity: Medium. Acceptance: zero `window.confirm`/`alert(` in `src/components`. Tests: ratchet counting both.

### F-UXS-003 — Table layer fragmented; 157 files draw a raw `<table` with no shared shell
Severity: Medium. Class: Architecture/Code quality. Confidence: VERIFIED.
Files: `src/components/ui/sortable-table.tsx`; `src/components/admin/admin-design-system.tsx:383`; `src/components/employee-portal/portal-primitives.tsx:284`; `src/components/phoenix-crm/ui.tsx`; `src/components/resignations/resignations-ui.tsx`.
Description: five shells (Admin, Portal, Crm, Rg, none) plus 157 raw-table files; sorting shared in 20 files and rebuilt in 19; pagination shared in 6 and rebuilt in 22; search rebuilt in 96. No `ui/table`.
Impact: a change to column behaviour, empty state or phone fallback needs touching many files; fits-the-screen compliance is only as good as the ratchet (`table-structure-ratchet` baseline `noColgroup 69`).
Fix: one table shell fed by the current two shells. Complexity: High. Acceptance: ratchet baselines fall. Tests: extend `table-structure-ratchet.test.ts`.

### F-UXS-004 — `zod` is a dependency nobody imports; validation is hand-rolled on both sides
Severity: Medium. Class: Code quality. Confidence: VERIFIED.
Files: `package.json:196`; 103 of 1,256 API routes with manual body checks; 43 client files with `setError("Please …")`.
Description: no schema, no shared validation message, no client/server parity. Impact: server and client rules can drift, an unused dependency enlarges the install. Fix: adopt zod at API boundaries first, or remove it. Complexity: Medium-High. Tests: per-route invalid-body tests.

### F-UXS-005 — Form accessibility wiring is thin
Severity: Medium. Class: UX/Accessibility. Confidence: VERIFIED (counts), UNVERIFIED (per-field).
Files: `src/components/ui/form-tokens.ts` (`phxFieldMessageClassName`, `phxRequiredMarkClassName`); `src/components/ui/form-kit.tsx` (`FormField`, `FormError`).
Description: `aria-invalid` in 7 files, `aria-describedby` in 6, `aria-required` in 0, `aria-errormessage` in 0, against 461 files with raw controls; errors are visual text beside the field. `required` is used in 146 files.
Impact: screen-reader users are not told which field is wrong or required. Fix: wire `FormField` to set `id`, `aria-describedby`, `aria-invalid`, `aria-required` for its child. Complexity: Medium. Tests: DOM test over `FormField`.

### F-UXS-006 — Unsaved-changes protection exists in 6 files
Severity: Low. Class: UX. Confidence: LIKELY (confirm by editing then navigating away on a long wizard such as `/employee-portals/outstation`).
Description: `beforeunload` in 6 files; 49 files contain `<form` and many more are multi-step. Fix: shared guard in the wizard shell (`form-kit` `FormWizard`). Complexity: Medium.

### F-UXS-007 — Page titles and breadcrumbs: metadata on 14 of 516 pages, no breadcrumbs
Severity: Medium. Class: UX. Confidence: VERIFIED.
Files: `app/layout.tsx:70`; `src/components/layout/document-title-sync.tsx`; `src/lib/navigation/module-title.ts`.
Description: authenticated tab titles are set client-side after hydration; no breadcrumb component; back links ad hoc in 95 files. Impact: browser history, bookmarks and tab titles are generic until hydration; deep admin pages offer no trail. Fix: per-route `metadata` from `module-title.ts`; one breadcrumb or back component. Complexity: Medium. Tests: a test that every `page.tsx` resolves a title.

### F-UXS-008 — No `not-found.tsx`
Severity: Low. Class: UX. Confidence: VERIFIED (no file under `app/`).
Impact: a mistyped link shows Next's default unbranded page. Fix: add `app/not-found.tsx` using `RouteErrorState`. Complexity: Low.

### F-UXS-009 — Empty states hand-built per module
Severity: Low. Class: UX/Code quality. Confidence: VERIFIED.
Files: examples `src/components/crm/kpis-chrome.tsx` (`KpiEmptyState`), `src/components/resignations/resignations-ui.tsx` (`RgEmpty`), `src/components/phoenix-crm/ui.tsx` (`CrmEmpty`), `src/components/hr/talent-acquisition/panel.tsx` (`TaEmpty`), `src/components/recruitment/recruitment-premium.tsx` (`RecruitmentEmptyState`).
Description: 30+ local functions; 448 files with hand-typed "No … found" text; `PortalEmptyState` covers the portal only (120 files). Fix: shared `EmptyState`. Complexity: Low-Medium.

### F-UXS-010 — Clickable non-interactive elements without keyboard support
Severity: Medium. Class: UX/Accessibility. Confidence: VERIFIED (pattern), LIKELY (keyboard missing in each).
Files: `src/components/employees/employee-management.tsx` (5), `src/components/marketing-requests/marketing-coverage-report-workspace.tsx` (5), `src/components/sales/sos-dashboard-impl.tsx` (5), `src/components/action-center/action-center-hub.tsx` (4).
Description: 60 `div|span|li|td|tr onClick` sites in 34 files; 3 files also set `role`/`tabIndex` in the same tag. Fix: convert to `<button>` or add role, `tabIndex` and key handling. Complexity: Low per site. Tests: lint rule `jsx-a11y/click-events-have-key-events`.

### F-UXS-011 — Type size and colour bypass the tokens at scale
Severity: Medium. Class: UX/Code quality. Confidence: VERIFIED.
Files: `src/components/recruitment` (485 `text-[Npx]`), `devices` (266), `offers/joining-form-page.tsx` (142 hex), `employee-portal/employee-portal-dashboard.tsx` (92 hex), `sales/weekly/weekly-dashboard-view-impl.tsx` (66 hex).
Description: 1,536 `text-[Npx]` across 34 distinct sizes (66 below 10 px, 782 at 10–11.5 px) while `text-phx-*` tokens exist (about 7,100 uses); 2,606 hex literals in 273 files; 1,576 arbitrary-hex classes in 201 files; 36,130 raw palette classes against 13,641 token classes. Part is owner-exempt (offers, identity card, payroll look). Impact: small type is hard to read on a phone and the look cannot be re-themed from tokens. Fix: map the common sizes to `text-phx-*`; migrate the non-exempt hex values. Complexity: High. Tests: ratchet on `text-[Npx]` under 11 px.

### F-UXS-012 — Date/number formatting is ad hoc beside the shared helpers
Severity: Medium. Class: Code quality/UX. Confidence: VERIFIED (counts), LIKELY (zone effect).
Files: `src/lib/format/cairo-datetime.ts`, `src/lib/i18n/format.ts` (shared); 128 component files define their own `formatDate`/`formatMoney`/`formatNumber`; 555 `toLocale*String(` calls.
Description: two shared helper families plus per-file formatters; only 41 of 555 locale calls name a `timeZone`. The ratchet (`instant-format-timezone-ratchet`, baseline 7) covers unzoned `Intl` instants. Impact: the same figure can print differently on two screens (separators, rounding, zone). Fix: route through `src/lib/format`. Complexity: Medium. Tests: extend the ratchet to `toLocale*String` on dates.

### F-UXS-013 — Heavy client components in the shell and workspaces
Severity: Medium. Class: Performance/Code quality. Confidence: VERIFIED (sizes), UNVERIFIED (bundle effect).
Files: `src/components/recruitment/recruitment-workspace.tsx` (6,458 lines), `employees/employee-management.tsx` (4,788), `employee-portal/plans-workspace.tsx` (4,412), `employee-portal/marketing-validation-workspace.tsx` (4,315), `payroll/payroll-dashboard.tsx` (4,077); `@dnd-kit` in `layout/sidebar.tsx`.
Description: 868 of 1,054 component files are client components; 25 exceed 2,000 lines. Heavy libraries are mostly behind dynamic imports, but `@dnd-kit` is statically in the sidebar (every page). Fix: split by tab and lazy-load. Complexity: High. Tests: bundle-size budget in CI.

### F-UXS-014 — Action wording varies
Severity: Low. Class: UX. Confidence: VERIFIED. Description: Remove 46 / Delete 25, Reject 33 / Decline 7, Save 89 / Submit 10 / Confirm 23, Back 87 / Go back 1. Fix: a label glossary in `form-kit`. Complexity: Low.

### F-UXS-015 — Dark mode is latent infrastructure
Severity: Low. Class: Code quality. Confidence: LIKELY (no toggle found; UNVERIFIED in browser: open the topbar at desktop width).
Files: `src/styles/tokens.css:325`, `app/globals.css:246`, `src/components/layout/theme-provider.tsx`; `dark:` in 10 files.
Description: `.dark` tokens, provider and storage exist; a single caller of `setTheme(` (the offer designer). Impact: dead code or a half-feature; 36,130 raw palette classes have no dark counterpart. Fix: decide with the owner; remove or finish. Complexity: Medium.

### F-UXS-016 — Phone width: 35 pages show no table or phone treatment in the code graph
Severity: Medium. Class: UX. Confidence: UNVERIFIED (graph heuristic; needs the `main` scroll measurement at 375 px).
Files/pages: 18 table pages with no phone layout evident (`/admin/approvals-hub`, `/attendance/holiday-calendar`, `/admin/finance-command-center`, `/admin/workflow-control`, `/admin/ceo-email`, `/admin/sato-email`, `/admin/email-templates`, `/admin/data-backup`, `/probation/cases/[caseId]`, `/employee-portals/approvals-hub`, …) and 17 with no evident treatment (list in G). Fix: measure first; add the card fallback where a table overflows. Complexity: Medium. Tests: `tests/table-structure-ratchet.test.ts` `noPhoneLayout` (baseline 19).
- **19 November 2026 — Still unverified.** It needs the 375-pixel measurement of each page's main area, which needs the browser pass. Of the ten named page folders, only the approvals hub changed since the audit (2 commits), and the ratchet still allows 19 pages with no phone layout (`tests/table-structure-ratchet.test.ts:27`).
- **19 November 2026, 01:45 to 02:05 Cairo — 12 of the 27 listed pages measured in production, and all 12 fit.** Opened as the Super Admin in the owner's Chrome at 1440 and 375 CSS pixels (continuation, section 14): the eight named admin table pages, `/admin/action-center` (it lands on the approvals hub) and the three sales dashboards. On every one the page does not scroll sideways, `main` is exactly the window's width (364 of 364 pixels at 375), nothing in the content scrolls sideways and nothing passes the right edge. The one sideways scroll found is in the admin menu drawer: 312 pixels of content in 308 on the approvals hub and Finance Command Center (`phoenix-admin-sidebar-scroll`), a 4-pixel scroll when the drawer is open. Not laid out at 375: `/probation/cases/[caseId]` (needs a case), `/employee-portals/approvals-hub` (and `/employee-portals/actions`, which goes to it), `/admin/field-crm` and `/admin/outstation/expense-command` — the last two have no `overflow-x-auto` and no fixed minimum width in their HTML — and the 10 "no evident treatment" pages the audit never named. Proposed severity: Low, since every page measured fits and the code-graph test over-reports. Confidence stays UNVERIFIED until the rest are measured.

### F-UXS-017 — Overlapping primitives: badge, button, select, toast
Severity: Medium. Class: Code quality. Confidence: VERIFIED.
Description: 171 badge/chip/pill definitions and 97 hand-rolled badge spans versus `ui/badge` (68 files; its header documents the same drift); two button systems (`cva` and `phxButton*ClassName`); five select flavours; sonner plus inline banners plus `setNotice` state in 105 files. Fix: finish the badge migration the badge file describes; settle on one toast route. Complexity: Medium.

### F-UXS-018 — Positive and accepted: locked look is mechanically pinned
Severity: Low (information). Class: UX. Confidence: VERIFIED. Not a defect and no change proposed: radius tokens are 0 (`tokens.css:167-169`); sonner squared (`globals.css:1323`); `SELF_SKINNED_CAP = 0`; ratchets: fits-the-screen 205, no-ellipsis 140, table-structure `{69,19,19,21}`, square-edge portal 153, square-edge unshelled 0, instant-format 7. Raw conformance counts for reference only: `rounded-*` 3,022 occurrences in 343 files (squared by tokens/sweeps), `rounded-full` 494 in 132 files, `truncate`/`line-clamp`/`text-ellipsis` class tokens 102 in 57 files (plus 525 `…` strings in code, mostly messages), `border-radius` literals 12. Not counted by any ratchet: `rounded-full` inside a shell is swept to 0 only because of the descendant selector; outside a shell it renders round (`platform-design-tokens.md` first rule).

## 9. Not inspected, and why

- **Rendered output.** No page loaded at 375 px or desktop; no computed radius, `scrollWidth`, contrast, focus order, touch-target or tab-title read. Every UNVERIFIED line above names its page. Needed: the browser measurement set out in the repository's interface-rules review checklist, step 6, on the pages listed in G. **19 November 2026:** 12 of the pages listed in G were measured in production at 1440 and 375 pixels, and the computed corner radius was read on two pages (continuation, section 14; F-UXS-016). Contrast, focus order, touch targets and tab titles are still not read.
- **Bundle weight.** No build; client weight is inferred from source (static vs `import()`), not from a bundle analyser.
- **Label association and heading order.** A reliable count needs an axe-style scan in a browser; my regex attempt was discarded (see F).
- **Per-dialog behaviour** for the 62 overlays and the 8 role-dialog files without the hook (popover versus modal) was not read individually.
- **Colour-only status** across 490 files was not classified.
- **The 40-page sample and the 479-page classification** use an import-graph heuristic (phone class anywhere within three imports), so it can read "has treatment" for a page whose main table has none. Documents, PDFs and emails (`src/lib/*`) were not assessed for UI consistency; the document identity is out of scope here.
