// THE MODULE GROUPS — the 21 groups the owner's module list is read in (owner, 23 Dec 2026: "group system modules so to
// be listed here every group name under it its module", then "save the 21 groups in the module map").
//
// Read by build.mjs, which writes the module directory in docs/module-memory.md under these headings, and by any answer
// that lists the modules. A new module is added to its group here; until then it is listed under UNGROUPED and named by
// `build.mjs --health`, and it never fails a pull request. A module the memory fold splits off (`continues`) is in its
// parent's group by itself.

export const UNGROUPED = "Not in a group yet";

const ids = (/** @type {string} */ text) => text.trim().split(/\s+/);

/** @type {ReadonlyArray<{ title: string, modules: ReadonlyArray<string> }>} */
export const MODULE_GROUPS = [
  { title: "People and the HR lifecycle", modules: ids("employees employees-hiring employees-history employee-360 probation resignations org approvals fake-location-holds medical-insurance") },
  { title: "Time off, attendance and calendars", modules: ids("time-off leave-balance national-holidays private-calendar company-activity-report") },
  {
    title: "Payroll, incentives and expenses",
    modules: ids("payroll payroll-automated payroll-disputes payroll-files incentives expenses expenses-approvals expenses-capture expenses-screens"),
  },
  {
    title: "Recruitment and hiring papers",
    modules: ids(`recruitment recruitment-workspace recruitment-inbound recruitment-cv-reading recruitment-interviews recruitment-job-posts
      recruitment-mr-hiring recruitment-offers recruitment-hiring-docs-tracker hiring-documents trusted-timestamps`),
  },
  {
    title: "Phoenix CRM: the list, customers and places",
    modules: ids(`phoenix-crm phoenix-crm-approvals phoenix-crm-reference-list phoenix-crm-list-sheet phoenix-crm-list-speed phoenix-crm-focus-list
      phoenix-crm-polyclinic phoenix-crm-new-hire-accounts phoenix-crm-requests`),
  },
  {
    title: "Phoenix CRM: visits and the rep's plan",
    modules: ids(`phoenix-crm-visits phoenix-crm-visit-company phoenix-crm-visit-pharmacy phoenix-crm-visit-report phoenix-crm-call-prep
      phoenix-crm-first-visit-notice phoenix-crm-week-plan prospection`),
  },
  {
    title: "Phoenix CRM: validating a place and Place checks",
    modules: ids(`phoenix-crm-validation phoenix-crm-validation-reviews phoenix-crm-signboard phoenix-crm-place-checks phoenix-crm-place-check-desk
      phoenix-crm-place-decisions phoenix-crm-place-review-deck phoenix-crm-place-checks-speed`),
  },
  {
    title: "Phoenix CRM: the managers' plans",
    modules: ids(`phoenix-crm-manager-plan phoenix-crm-manager-plan-admin-work phoenix-crm-manager-plan-conversation phoenix-crm-manager-plan-sharing
      phoenix-crm-manager-plan-training-manager phoenix-crm-manager-customer-marks phoenix-crm-manager-ride-alongs phoenix-crm-manager-week-glance`),
  },
  { title: "Phoenix CRM: boards and reports", modules: ids("phoenix-crm-boards phoenix-crm-integrity-board-screen phoenix-crm-refused-readings phoenix-crm-reports") },
  {
    title: "Field CRM analytics, KPIs and ranks",
    modules: ids(`crm crm-board-reads crm-doctor-lists crm-double-visit-focus crm-field-reports crm-kpis crm-sync crm-unified-doors rep-ranks
      spotlight-sheet weekly-planning`),
  },
  { title: "Coaching, training and tablets", modules: ids("coaching open-badges devices devices-positions") },
  {
    title: "Sales: Monthly Closing, targets and reviews",
    modules: ids("sales-closing sales-closing-screens sales-closing-exports sales-closing-sql sales-attribution sales-business-review sales-make-it-happen"),
  },
  {
    title: "Sales: Source of Sales and weekly sales",
    modules: ids("sales-imports sales-distributor-codes sales-master-map sales-normalizer-templates sales-bricks weekly-sales"),
  },
  {
    title: "Direct and online orders",
    modules: ids("direct-orders direct-order-receipts direct-orders-look direct-orders-search direct-orders-venue-proof satoslim-orders"),
  },
  {
    title: "Marketing",
    modules: ids(`marketing marketing-request-form marketing-approval-chain marketing-customer-edit marketing-functions marketing-list-check
      marketing-pharmacy-codes marketing-roi pharmacy-register`),
  },
  {
    title: "Medical, quality and production",
    modules: ids(`report-it clinical-trials market-watch aegis-in-phoenix production-planning production-planning-products production-planning-later-products
      production-planning-screen`),
  },
  { title: "Portal and dashboards", modules: ids("portal portal-executive-landings portal-manager-boards portal-landing-speed") },
  {
    title: "Email, notifications and Phoenix Support",
    modules: ids(`notifications notifications-delivery email-composers turbify turbify-provisioning support-bot support-bot-assistant support-bot-fixes
      support-bot-owner-desk support-bot-reaching-out`),
  },
  {
    title: "Platform and database",
    modules: ids(`platform platform-access platform-sessions platform-ai platform-design-tokens platform-observability platform-system-audit
      platform-page-files platform-page-timings platform-offsite-copy platform-lookalike-domains phoenix-record database database-migrations database-performance`),
  },
  {
    title: "Engineering: tests, releases and Git",
    modules: ids(`engineering engineering-ci-machine engineering-ci-verdicts engineering-tests engineering-merges engineering-deploys
      engineering-railway-cli engineering-secrets engineering-field-day git-worktrees git-worktrees-retire`),
  },
  {
    title: "Work sessions and this laptop",
    modules: ids("sessions sessions-claude-app sessions-dev-servers sessions-machine sessions-memory sessions-parallel"),
  },
];

/**
 * The modules under their groups, every module exactly once: in the first group that names it, else its parent's, else
 * UNGROUPED at the end. An empty group is left out.
 * @template {{ id: string, continues?: string }} M
 * @param {ReadonlyArray<M>} modules
 * @param {ReadonlyArray<{ title: string, modules: ReadonlyArray<string> }>} [groups]
 * @returns {Array<{ title: string, modules: M[] }>}
 */
export function groupedModules(modules, groups = MODULE_GROUPS) {
  const byId = new Map(modules.map((mod) => [mod.id, mod]));
  /** @param {M | undefined} mod @param {Set<string>} seen @returns {number} */
  const placeOf = (mod, seen = new Set()) => {
    if (!mod || seen.has(mod.id)) return groups.length;
    seen.add(mod.id);
    const at = groups.findIndex((group) => group.modules.includes(mod.id));
    return at >= 0 ? at : mod.continues ? placeOf(byId.get(mod.continues), seen) : groups.length;
  };
  /** @type {Array<{ title: string, modules: M[] }>} */
  const out = [...groups.map((group) => ({ title: group.title, modules: /** @type {M[]} */ ([]) })), { title: UNGROUPED, modules: [] }];
  for (const mod of modules) out[placeOf(mod)].modules.push(mod);
  groups.forEach((group, at) => {
    const order = (/** @type {M} */ mod) => (group.modules.includes(mod.id) ? group.modules.indexOf(mod.id) : group.modules.length);
    out[at].modules.sort((left, right) => order(left) - order(right));
  });
  return out.filter((group) => group.modules.length > 0);
}

/**
 * What is out of date in the list, for `build.mjs --health`: never a failure.
 * @param {ReadonlyArray<{ id: string, continues?: string }>} modules
 * @param {ReadonlyArray<{ title: string, modules: ReadonlyArray<string> }>} [groups]
 * @returns {string[]}
 */
export function groupNotes(modules, groups = MODULE_GROUPS) {
  const known = new Set(modules.map((mod) => mod.id));
  const named = groups.flatMap((group) => group.modules);
  const loose = groupedModules(modules, groups).find((group) => group.title === UNGROUPED)?.modules ?? [];
  return [
    ...loose.map((mod) => `${mod.id} is in no group: add it to scripts/module-memory/groups.mjs`),
    ...named.filter((id) => !known.has(id)).map((id) => `${id} is named in scripts/module-memory/groups.mjs and is no module`),
    ...named.filter((id, at) => named.indexOf(id) !== at).map((id) => `${id} is named in two groups in scripts/module-memory/groups.mjs`),
  ];
}
