import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  PORTAL_SOS_ACTION_ROLES,
  PORTAL_SOS_ROLES,
  canReadPharmacyActions,
  computePortalSosVisibility,
  isPortalSosActionsRole,
  isPortalSosRole,
} from "../src/lib/sales/portal-sos-dashboard.ts";
import { sourceOfSalesPageItems } from "../src/config/system-navigation.ts";

function readSource(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
}

// Guards the employee-portal Source-of-Sales scope + smart-filter rules:
//   - which roles may open the dashboard,
//   - which filters are shown/hidden per scope shape (the security-sensitive UX rule), and
//   - that the engine still enforces product + region lockdown server-side (source pins).
export function runPortalSosScopeTests() {
  // ── Role gate ───────────────────────────────────────────────────────────────
  for (const role of [
    "District Manager",
    "Regional Manager",
    "National Sales Manager",
    "Product Manager",
    "Group Product Manager",
    "Marketing Manager",
  ] as const) {
    assert.equal(isPortalSosRole(role), true, `${role} must access portal SoS`);
  }
  for (const role of ["Medical Rep", "SFE Manager", "CEO", "Super Admin", "Employee", "Manager"] as const) {
    assert.equal(isPortalSosRole(role), false, `${role} must NOT access portal SoS`);
  }
  assert.equal(PORTAL_SOS_ROLES.length, 6, "exactly six roles get the portal SoS distributor dashboard");

  // ── Pharmacy action lists: the six plus the Medical Rep (owner, 2026-09-14) ──
  for (const role of [...PORTAL_SOS_ROLES, "Medical Rep"] as const) {
    assert.equal(isPortalSosActionsRole(role), true, `${role} must see the pharmacy action lists`);
  }
  for (const role of ["SFE Manager", "CEO", "Super Admin", "Employee", "Manager"] as const) {
    assert.equal(isPortalSosActionsRole(role), false, `${role} must NOT reach the portal pharmacy action lists`);
  }
  assert.equal(PORTAL_SOS_ACTION_ROLES.length, 7, "exactly seven roles get the pharmacy action lists");

  // The CEO, the Super Admin and the SFE Manager read the same lists company-wide from the admin
  // Field Sales page (owner, 2026-11-20: the sheet download, then "Add SFE Manager") — nobody else.
  for (const role of [...PORTAL_SOS_ACTION_ROLES, "CEO", "Super Admin", "SFE Manager"] as const) {
    assert.equal(canReadPharmacyActions(role), true, `${role} may read the pharmacy action lists`);
  }
  for (const role of ["Employee", "Manager", "Finance Manager", "HR Operations"] as const) {
    assert.equal(canReadPharmacyActions(role), false, `${role} must NOT read the pharmacy action lists`);
  }

  // The SFE Manager opens the admin Field Sales page for the lists ONLY — the company dashboard there
  // stays the CEO's and the Super Admin's — and finds it from a Source of Sales hub card.
  const adminPage = readSource("../app/(admin)/admin/field-sales/source-of-sales/page.tsx");
  assert.ok(adminPage.includes('const listsOnly = access.role === "SFE Manager";'), "the SFE Manager gets in, for the lists");
  assert.ok(adminPage.includes("{listsOnly ? null : ("), "the company dashboard is not rendered for the SFE Manager");
  const hubCard = sourceOfSalesPageItems.find((item) => item.href === "/admin/field-sales/source-of-sales");
  assert.ok(hubCard && "roles" in hubCard && hubCard.roles?.includes("SFE Manager"), "the SFE Manager has a hub card to the lists");

  // The rep is admitted to the ACTION LISTS only. The page must still gate the distributor dashboard on
  // isPortalSosRole (region-level scope would show a rep his sibling areas), and the lists must narrow
  // him to his own area after the load and never reveal El Qema.
  const page = readSource("../app/employee-portals/source-of-sales/page.tsx");
  assert.ok(page.includes("isPortalSosActionsRole(access.role)"), "the page admits the action roles");
  assert.ok(
    page.includes("const showDistributorDashboard = isPortalSosRole(access.role);"),
    "the distributor dashboard stays behind the six-role gate",
  );
  const actionsRoute = readSource("../app/api/employee-portals/source-of-sales/actions/route.ts");
  assert.ok(actionsRoute.includes("canReadPharmacyActions(access.role)"), "the actions API gates by role");
  const exportRoute = readSource("../app/api/employee-portals/source-of-sales/actions/export/route.ts");
  assert.ok(exportRoute.includes("canReadPharmacyActions(access.role)"), "the sheet download gates by the same role rule");
  assert.ok(exportRoute.includes('assertPermission(access, "sales", "read")'), "the sheet download asserts sales:read");
  assert.ok(exportRoute.includes("loadPortalPharmacyActions("), "the sheet is built by the screen's own loader, never a second read");
  assert.ok(actionsRoute.includes('assertPermission(access, "sales", "read")'), "the actions API asserts sales:read");
  const actionsLoader = readSource("../src/lib/sales/sos-pharmacy-actions-loader.ts");
  assert.ok(
    actionsLoader.includes('access.role === "Medical Rep"') && actionsLoader.includes("resolveTerritoryRootScope(access)"),
    "a rep is narrowed to the areas the Territory Drilldown resolves for him",
  );
  assert.ok(actionsLoader.includes("narrowClosingDetailsToAreas(details, areaCodes)"), "area narrowing runs after the load");
  assert.ok(actionsLoader.includes("listPublishedPeriodsForLine"), "published closings only");
  assert.ok(!actionsLoader.includes("revealSource: true"), "the action lists never reveal El Qema");

  // ── Filter visibility per scope shape ─────────────────────────────────────────
  const line = (...names: string[]) => new Set(names.map((n) => n.toLowerCase()));
  const region = (...codes: string[]) => new Set(codes.map((c) => c.toUpperCase()));

  // DSM: single line, single region → line hidden, region HIDDEN, area shown.
  const dsm = computePortalSosVisibility(line("pedia"), region("CAI"));
  assert.equal(dsm.line, false, "DSM line hidden");
  assert.equal(dsm.region, false, "DSM region hidden (single fixed region)");
  assert.equal(dsm.area, true, "DSM area shown");
  assert.equal(dsm.product, true);
  assert.equal(dsm.distributor, true);

  // RM: single line, multiple regions → line hidden, region SHOWN.
  const rm = computePortalSosVisibility(line("pedia"), region("CAI", "ALX", "DLT"));
  assert.equal(rm.line, false, "RM line hidden");
  assert.equal(rm.region, true, "RM region shown (his regions)");

  // NSM: single line, no region lock → line hidden, region shown.
  const nsm = computePortalSosVisibility(line("pedia"), null);
  assert.equal(nsm.line, false, "NSM line hidden");
  assert.equal(nsm.region, true, "NSM region shown");

  // PM/GPM: single line, no region lock → line hidden, region shown (product scope handled separately).
  const pm = computePortalSosVisibility(line("cns"), null);
  assert.equal(pm.line, false, "PM line hidden");
  assert.equal(pm.region, true, "PM region shown");

  // MM: three lines → line SHOWN, region shown.
  const mm = computePortalSosVisibility(line("pedia", "cns", "anti infective"), null);
  assert.equal(mm.line, true, "MM line shown (3 lines)");
  assert.equal(mm.region, true, "MM region shown");

  // Company (null line set) → line shown.
  const company = computePortalSosVisibility(null, null);
  assert.equal(company.line, true, "company line shown");

  // Period is always available.
  for (const v of [dsm, rm, nsm, pm, mm, company]) {
    assert.equal(v.period, true);
    assert.equal(v.area, true);
    assert.equal(v.product, true);
    assert.equal(v.distributor, true);
  }

  // ── Engine server-side lockdown pins ──────────────────────────────────────────
  const engine = readSource("../src/lib/sales/sos-dashboard.ts");
  assert.ok(
    engine.includes("scopeProductCodes && !scopeProductCodes.has(row.productCode.toUpperCase())"),
    "engine keepExec must enforce product-code lockdown",
  );
  // The region lockdown moved behind a named function when the board began GROUPING by the
  // organogram region instead of the geographic one. The property being guarded did not move: the
  // ACCESS test must stay on the geographic `regionCode`, because that is the dimension the RPC
  // push-down filters on. Testing access against the organogram code would compare "UE-1" against a
  // bound built from "UE" and reject every row the viewer owns — and that failure is not an error,
  // it is an EMPTY BOARD, which a user reads as "I sold nothing".
  //
  // So it is pinned in both halves: that keepExec still runs it, and that the function itself reads
  // the geographic column and never the operational one. The second half is the one that matters
  // now — the two codes are both plain strings, so swapping them is a one-word edit that nothing
  // else in this repository can see.
  assert.ok(
    engine.includes("if (!rowIsInRegionScope(scopeRegionCodes, row)) return false;"),
    "engine keepExec must enforce region-code lockdown",
  );
  const regionBasis = readSource("../src/lib/sales/sos-region-basis.ts");
  const scopeFnStart = regionBasis.indexOf("export function rowIsInRegionScope");
  assert.ok(scopeFnStart >= 0, "rowIsInRegionScope must exist in sos-region-basis.ts");
  // Bounded on the function's own closing brace, not a fixed byte window, so re-wording the doc
  // comment that follows it cannot false-fail this.
  const scopeFn = regionBasis.slice(scopeFnStart, regionBasis.indexOf("\n}", scopeFnStart));
  assert.ok(
    scopeFn.includes("scopeRegionCodes.has(row.regionCode.toUpperCase())"),
    "the region access lockdown must test the GEOGRAPHIC region code",
  );
  assert.ok(
    !scopeFn.includes("operationalRegionCode"),
    "the region access lockdown must NEVER test the organogram region code — it would empty a scoped viewer's board",
  );
  assert.ok(
    engine.includes("canSeeCrossLineGeography") && engine.includes("emptyRpcRows"),
    "engine must skip brick/customer RPCs for non-company callers (perf)",
  );
  // Performance: the detail RPC must receive the scope ∩ filter selection so the database
  // pre-filters, rather than returning the whole company and filtering only in keepExec.
  assert.ok(
    engine.includes('"phx_exec_distributor_product"') &&
      engine.includes("p_products: trendProductCodes") &&
      engine.includes("p_regions: trendRegionCodes") &&
      engine.includes("p_exclude_codes: excludeCodes"),
    "engine must push scope+filter selection into the phx_exec_distributor_product RPC",
  );
  // Head Office line is confidential — CEO/Super Admin only. Pinned at the row filter, the filter
  // options (line + products), and the trend so it can never leak to any other role.
  assert.ok(
    engine.includes("!canSeeHeadOffice && isHeadOfficeLine(row.officialLine)"),
    "engine keepExec must strip the Head Office line for non-CEO/Super-Admin",
  );
  assert.ok(
    engine.includes("canSeeHeadOffice || !isHeadOfficeLine(p.line)"),
    "engine must strip Head Office products from the filter options",
  );
  const accessScope = readSource("../src/lib/sales/access-scope.ts");
  assert.ok(
    /export function canViewHeadOfficeLine/.test(accessScope) && /role === "CEO" \|\| role === "Super Admin"/.test(accessScope),
    "Head Office line visibility must be limited to CEO / Super Admin",
  );

  // The portal API must resolve scope from the session and reject non-SoS roles.
  const route = readSource("../app/api/employee-portals/source-of-sales/route.ts");
  assert.ok(route.includes("isPortalSosRole(access.role)"), "portal SoS API must gate by role");
  assert.ok(route.includes("getPortalSosDashboard"), "portal SoS API must use the scoped wrapper");

  // ── Area scoping — a region-locked viewer (RM / DSM) must never see areas outside his regions ──
  // Single-region detection is exactly "one region in scope" (DSM); this is the same condition that
  // hides the Region filter, so the two must stay in agreement.
  assert.equal(dsm.region, false, "single-region viewer hides the Region filter");
  assert.equal(rm.region, true, "multi-region viewer (RM) shows the Region filter");

  const wrapper = readSource("../src/lib/sales/portal-sos-dashboard.ts");
  // RM's region universe is his managed reporting subtree, forwarded to the engine as the override.
  assert.ok(
    wrapper.includes("resolveRegionalManagerRegionCodes") && /regionCodes = regionOverride/.test(wrapper),
    "RM region scope must come from his managed reporting subtree",
  );
  // isSingleRegion is derived from the region set size and exported to the client for layout.
  assert.ok(
    wrapper.includes("regionCodes !== null && regionCodes.size === 1"),
    "wrapper must derive isSingleRegion from the region set size",
  );
  // The Area filter dropdown is trimmed to the viewer's in-scope regions — never the whole company.
  assert.ok(
    wrapper.includes("regionCodes.has(String(area.region).toUpperCase())"),
    "wrapper must trim Area options to the viewer's region scope",
  );

  // ── Distributor scoping — no natural 1:1 region/line tag, so it's resolved via a dedicated
  // scope-stable RPC (all-time, independent of the selected period) rather than a per-row field. ──
  assert.ok(
    wrapper.includes('supabase.rpc("phx_sos_distinct_distributors"'),
    "wrapper must resolve allowedDistributorCodes via the scope-stable phx_sos_distinct_distributors RPC",
  );
  assert.ok(
    /if \(error\) return new Set\(\);/.test(wrapper),
    "distributor scope lookup must fail CLOSED (empty Set) on an RPC error, never fall back to unrestricted",
  );
  assert.ok(
    wrapper.includes("const distributorCodes = resolveAllowedDistributorCodes(lineKeys, regionCodes, salesScope);") &&
      wrapper.includes("return { ...bounds, allowedDistributorCodes: await distributorCodes };"),
    "resolvePortalSosScope must resolve allowedDistributorCodes alongside lineKeys/regionCodes",
  );
  assert.ok(
    wrapper.includes("allowedDistributorCodes && new Set([...allowedDistributorCodes].map((code) => distributorCompanyCode(code).toUpperCase()))") &&
      wrapper.includes("allowedCompanies.has(distributor.code.toUpperCase())"),
    "trimFilterOptions must trim the distributor dropdown by the companies behind allowedDistributorCodes, for parity with lines/regions/areas/products",
  );

  // The admin (non-portal) SoS route must ALSO enforce PM/GPM product lockdown (and RM's region
  // subtree) by resolving the same portal scope when the caller is a portal-scoped role — otherwise
  // a Product/Group Product Manager hitting the admin route directly would see every product in
  // their line instead of just their assigned subset.
  const adminRoute = readSource("../app/api/sales/sos-dashboard/route.ts");
  assert.ok(
    adminRoute.includes("isPortalSosRole(access.role)") && adminRoute.includes("resolvePortalSosScope(access)"),
    "admin SoS route must resolve the portal scope for portal-scoped roles",
  );
  assert.ok(
    adminRoute.includes("getSosDashboard(filters, access, options)"),
    "admin SoS route must forward the resolved scope overrides into getSosDashboard",
  );

  // Engine: byArea is built from the region-locked `detail` set, and the Area Coverage denominator
  // (masterAreas) is itself scoped to the viewer's regions — so a region-locked caller can never see
  // or be measured against areas outside his regions.
  assert.ok(
    engine.includes("!scopeRegionCodes || scopeRegionCodes.has((a.regionCode ?? \"\").toUpperCase())"),
    "engine must scope the area-coverage denominator (masterAreas) to the viewer's regions",
  );
  assert.ok(
    /const byArea = groupByArea\(detail, totalValue\)/.test(engine),
    "engine byArea must be grouped from the region-locked detail rows",
  );
  // Single-region viewers get a "top area" insight instead of the useless "top region = 100%".
  assert.ok(
    engine.includes("if (input.singleRegion)") && engine.includes("is the top area at"),
    "engine must swap the top-region insight for a top-area insight when single-region",
  );

  // UI: DSM swaps "By region" for a vertical By-area chart and drops the Region breakdown tab;
  // multi-region viewers keep By region and gain a horizontal By-area chart.
  // portal-sos-dashboard.tsx is now a thin next/dynamic wrapper (performance follow-up); the
  // real implementation these assertions target lives in the sibling "-impl.tsx" file.
  const ui = readSource("../src/components/sales/portal/portal-sos-dashboard-impl.tsx");
  assert.ok(ui.includes("scope.isSingleRegion ?"), "UI must branch chart layout on isSingleRegion");
  assert.ok(ui.includes("<ColumnBars"), "UI must render the vertical ColumnBars chart for DSM By-area");
  assert.ok(
    ui.includes("singleRegion ? [] : [{ key: \"region\""),
    "UI must drop the Region breakdown tab for single-region viewers",
  );
}
