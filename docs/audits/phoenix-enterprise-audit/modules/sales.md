# Cluster audit — Sales, monthly closing, targets, territory, customer master data, production planning (prefix `SAL`)

Baseline: `origin/main` at `10e3a1486`. Read-only audit, 13 November 2026. Method and rules: `modules/README.md`.
Module memory read first: `sales-closing`, `sales-closing-exports`, `sales-closing-screens`, `sales-imports`, `sales-attribution`, `weekly-sales`, `production-planning`, `org` (`## Rules` and headlines). Everything those files lock is treated as intended design (see section 8).

## 1. Cluster summary

**What it is.** The distributor-file-to-published-number chain (import, normaliser, customer and brick mapping, territory attribution, the closing engine, publish, and every reader of the published figure), the weekly sales and stock tools, targets and Sales vs Target, the Business Review, Make It Happen, territory management and its public preview link, the customer master data folders, Pharmacy Search, the organogram and vacancy reports, the shared workbook kit, and the Production Planner (a self-contained toll-manufacturing tool).

**Size (counted from the tree and the route lists).**
- Pages: 39 under `app/(admin)/{sales,customer-360,reports}` plus `business-review`, about 13 sales, territory, pharmacy, customer and production-planning pages under `app/(admin)/admin/`, and about 20 under `app/employee-portals/` (monthly-closing, weekly-sales, weekly-stock, weekly-sheet, source-of-sales, sales-vs-target, targets, territory-management, territory-drilldown, team-performance, business-review, make-it-happen, production-planning), plus the public `app/share/territory/[token]`.
- API routes: 136 under `app/api/sales/` (weekly 24, monthly-import 22, normalizer 15, monthly-closing 13, database-mapping 12, targets 6, monthly-sales 6, mapping-database 5, customer-directory 4, and 25 groups of one to three), 22 under `production-planning`, 11 under `territory-management`, 5 under `reports/organogram`, 2 under `business-review`, and the small customer-identity, customer-360, pharmacy-master and customer-pharmacy-mapping groups. The two public territory share routes live under `app/api/share/territory/`.
- Domain code: `src/lib/sales/` is 212 top-level files plus seven sub-folders (`weekly` 64 files, `normalizer` 46, `master-data` 13, `make-it-happen` 12, `master-map` 11, `territory` 11, `ai` 1), about 82,800 lines in the top-level files alone. Other folders: `business-review` 38 files / 14.8k lines, `production-planning` 23 / 9.1k, `reports` 17 / 6.0k, `customer-360` 20 / 4.5k, `territory-management` 3 / 2.3k, `pharmacy-search` 12 / 2.4k, `export` 12 / 2.3k, `customer-identity` 6 / 2.0k, `geo` 5 / 1.6k, `google-maps` 4 / 1.2k, `sales-marketing-intelligence` 2 / 1.1k, `customer-pharmacy-mapping` 3 / 1.0k, `pharmacy-master` 2 / 0.35k, `geocoding` 1, `reference` 1.
- Components: `src/components/sales` about 51k lines, `production-planning` 3.6k (one file, 3,559 lines), `business-review` 5.6k, `territory-management` 2.0k, `customer-360` 1.3k, `reports` 1.4k, and small folders for the rest.
- Database: about 1,194 migration files in the repository, about 125 of them naming sos, closing, attribution, source_of_sales, store_split or monthly.

**Condition.** The closing engine itself is the most defended code in the product: period gates, a per-line freeze, a snapshot taken by a database trigger, a drift detector with a single door, advisory locks on every rollup rebuild, and pinned tests. The weak points are around it: a second sales read path (the Source of Sales dashboard and the CEO's emailed BI workbook read the import rollup, not the closing engine), three live ingestion front doors that each need every new money rule wired in, duplicate-file protection that is per period and not per content, sequential per-row RPC loops in the mapping save paths, very large single files, a dead legacy pipeline still in the tree, and five customer-identity folders with no single owner. Server-side permission checks are present on every route opened (no unguarded sales-data read found). The Production Planner has no data connection to sales or stock.

**Findings by severity:** Critical 0, High 1, Medium 8, Low 5 (14 in all).

## 2. Module records

Common to all SAL modules unless stated: Navigation entry is the sales hub and sidebar (`system-navigation.ts`) for admin roles and the employee-portal rail for field and manager roles; permission resource is `sales` with actions `read` and `import`, narrowed by `resolveSalesAccessScope` (line, region, district, seat) in `src/lib/sales/access-scope.ts` (620 lines); El Qema rows and restricted products (LA003, LA004, SS001) are masked in code for everyone but Super Admin and CEO.

---
**SAL-01 · Source of Sales import (monthly import, flat upload, normaliser)**
- Location: `src/lib/sales/monthly-distributor-import.ts` (4,937), `source-of-sales-upload.ts`, `sales-upload.ts` (1,151), `upload-validation.ts` (684), `parser.ts`, `normalizer/` (46 files; `service.ts`, `customer-map.ts`, `mapping.ts`, `multi-file.ts`, `ai-suggest.ts`), `import-epda-bonus-deduction.ts`, `sos-coverage.ts`, `import-coverage.ts`; pages `/sales/upload`, `/sales/import`, `/sales/normalizer`, `/sales/distributor-profiles`, `/sales/missing-data`, `/sales/diagnostics`; routes `api/sales/{monthly-import (22), normalizer (15), sales-upload (2), imports (3), import, distributors, diagnostics}`.
- Parent: none. Submodules: SAL-02, SAL-03.
- Purpose: turn each distributor's monthly sheet into validated `source_of_sales_import_batches` and `source_of_sales_import_rows`, with recognition by distributor profile, header folding, period detection, bonus handling, and rollup refresh.
- Primary users: Super Admin, SFE Manager, import-capable admins (`sales:import`).
- Main features: see section 3 (upload, validate, preview, commit, accept mappings, AI suggestion, multi-sheet upload, coverage report, template download, batch delete or void).
- Database: `source_of_sales_import_batches`, `_import_rows`, `_import_summaries`, `_distributors`, `_distributor_profile`, `_products`, `_product_aliases`; RPCs `phx_refresh_sos_fact_rollup`, `phx_refresh_sos_channel_rollup`, `phx_refresh_sos_distributor_product_rollup`, `phx_refresh_sos_customer_directory_rollup`, `phx_refresh_sos_import_summaries`, `sos_backfill_import_rows_from_customer_map`.
- API deps: OpenAI and the Claude fallback through `sales/ai/provider.ts` (`runWithSalesAiFailover`) for mapping suggestions; no other external service.
- Connected: SAL-02, SAL-03, SAL-04, SAL-07, SAL-13. Shared: `sales-workbook-kit.ts` for templates.
- Business rules: `sales-imports.md` (EPDA bonus deduction from October 2026 taken at store time; EPDA bulk 2 and pharmacies 2 are screen choices; no distributor bonus counted from September; a number with two readings is refused; several sheets of one distributor are one batch).
- Access: `assertPermission(access, "sales", "import")`; same-origin mutation enforced globally in `proxy.ts`.
- Problems: F-SAL-002, F-SAL-003, F-SAL-004, F-SAL-009. Status: Partial (parsers per distributor not read line by line). Evidence: files above, `sales-upload.ts:569-584,637`.

**SAL-02 · Customer, brick and area mapping (SoS master data and master map)**
- Location: `src/lib/sales/master-data/` (13), `master-map/` (11), `mapping-*.ts`, `customer-channel.ts` (961), `customer-directory.ts` (536), `master-workbook.ts`; pages `/sales/database-mapping`, `/sales/mapping-database`, `/sales/customer-mapping`, `/sales/customer-directory(/[distributor]/[clientCode])`; routes `database-mapping (12)`, `mapping-database (5)`, `customer-mapping (2)`, `customer-directory (4)`, `master-map`, `master-workbook`, `mapping-audit`, `brick-moves`.
- Purpose: the crosswalk from distributor customer code to brick, area and region; the store (warehouse) classification that drives the city split; brick moves and their drain queue.
- Users: Super Admin, SFE Manager (directory has six gates).
- Database: `source_of_sales_customer_map`, `_bricks`, `_areas`, `_regions`, `_blocks`, `_territory_aliases`, `_mapping_audit`, `_brick_move_files`; RPCs `sos_relocate_brick`, `sos_reconcile_import_rows_from_customer_map`, `sos_import_batch_touches_locked_closing`; cron `brick-move-drain`.
- Business rules: `sales-imports.md` (mapping guard retired, brick bin refuses active pharmacies, address first source of trust, store override lists, re-points queued).
- Problems: F-SAL-004, F-SAL-005, F-SAL-010. Status: Partial. Evidence: `normalizer/mapping.ts:250-252`, `normalizer/customer-map.ts:754,830`.

**SAL-03 · Attribution and rollups (the `au` engine)**
- Location: `src/lib/sales/attribution-*.ts`, `attribution-freshness.ts`, `closing-store-split-net.ts`, `store-sales-city-split.ts` (1,867), `contribution-respread.ts`, `closing-office-respread.ts`, `closing-bulk-allocation.ts`, `office-allocation.ts` (LOCKED), `source-of-sales-rollup-rebuild.ts`, `territory/` (11); cron `territory-restamp`, `mapping-guard-notify` (really the attribution freshness sweep); RPCs `phx_refresh_monthly_attribution`, `phx_refresh_attribution_for_period`, `phx_refresh_stale_attribution_periods`, `phx_monthly_store_split_net`, `phx_write_monthly_store_split_net`, `phx_monthly_attribution_reconcile`.
- Purpose: credit each sale to an area, then to the seat holder as of the month, with city split, Office respread, bulk allocation, El Qema.
- Database: `au.monthly_attribution_rollup`, `au.monthly_store_split_net`, `au.line_area_map` (as-of function `au.f_line_area_map_asof`), `au.occupancy_history`, `au.monthly_targets`; `source_of_sales_fact_rollup`, `_distributor_product_rollup`, `_channel_customer_rollup`, `_customer_directory_rollup` (tables rebuilt by RPC under per-batch advisory locks, no materialised views).
- Business rules: `sales-attribution.md`, `sales-closing.md`.
- Problems: F-SAL-008, F-SAL-012. Status: Partial (the SQL bodies were sampled, not read in full). Evidence: migrations named in section 7.

**SAL-04 · Monthly closing engine, publication, lock and drift**
- Location: `closing-engine-data.ts` (1,182), `closing-engine-fill.ts` (4,117), `closing-engine-template-generated.ts` (2,085), `monthly-closing-details.ts` (1,221), `monthly-closing-publication.ts` (493), `monthly-closing-lock.ts` (211), `closing-period-gate.ts`, `closing-publish-split-gate.ts`, `closing-publication-drift.ts` (544), `published-month-guard.ts`, `closing-load-gate.ts`, `unpublished-sales-access.ts`, `closing-area-merges.ts`, `closing-source-mask.ts`; pages `/sales/monthly-closing`, `/sales/closing-corrections`, `/sales/monthly-dashboard`, portal `monthly-closing`; routes `monthly-closing (13: publish, lock, details, go, export, premium-export, consolidated-export, consolidated-premium-export, rep-ranking-export, performance-review)`.
- Purpose: the one source of sales and target truth; publish per line and period; lock; drift detection.
- Users: Super Admin (publish, unpublish, lock, unlock), SFE Manager, CEO, managers by scope (portal read).
- Database: `monthly_closing_publications` (snapshot columns filled by BEFORE INSERT trigger, no delete), `monthly_closing_locks`, `phx_monthly_achievement`, `phx_sales_vs_target_range`, `phx_closing_customers`, `phx_closing_distributor_product`, `phx_closing_drift_overview`, `phx_closing_publication_drift`, `phx_factory_price(code, period)` and `source_of_sales_product_price_history`.
- Business rules: `sales-closing.md`, `sales-closing-screens.md` (all owner-locked).
- Cache invalidation on publish and unpublish: `invalidateClosingStoreSplitCache`, `invalidateCrmDailyForecastCache`, `invalidateAchievementStampedCaches`, `bumpCustomer360Cache` (`monthly-closing-publication.ts`, the block after the upsert and the end of `unpublishClosing`).
- Access: publish and lock routes assert `sales:import` and Super Admin (`publish/route.ts:21,53,68`). Problems: F-SAL-001, F-SAL-007, F-SAL-011. Status: Audited (engine internals Partial).

**SAL-05 · Closing exports, performance review, rep ranking workbooks**
- Location: `monthly-closing-export.ts` (4,219, frozen by owner), `closing-rep-ranking-workbook.ts` (2,177), `closing-performance-review.ts` (1,392), `closing-performance-review-export.ts` (1,179), `closing-consolidated-premium-export.ts`, `monthly-closing-consolidated-export.ts`, `rep-product-achievement-workbook.ts`, `closing-report-pdf.ts`, `closing-executive-look.ts`, `closing-workbook-lock.ts`, `closing-ranking-dress.ts`, `sales-workbook-kit.ts` (300).
- Purpose: the normal, portal, details, consolidated, premium, rep-ranking and performance-review downloads and the closing PDF.
- Business rules: `sales-closing-exports.md` (EPDA tab, Rows tab, the premium keeps its own look, the old export is frozen, unprotected workbooks, names not codes).
- Problems: F-SAL-007, F-SAL-013. Status: Partial.

**SAL-06 · Targets, Sales vs Target, rankings, vs-target page**
- Location: `monthly-targets.ts` (1,095), `vs-target.ts` (1,407), `vs-target-page.ts` (593), `portal-targets.ts`, `rankings.ts` (623), `closing-rep-ranking.ts` (561), `targets-template.ts`, `employee-achievement.ts`, `seat-tenure-credit.ts`; pages `/sales/targets`, `/sales/vs-target`, `/sales/rankings`, portal `sales-vs-target`, `targets`, `team-performance`; routes `targets (6)`, `vs-target`, `channels-by-rep`.
- Database: `au.monthly_targets`, `phx_upsert_monthly_targets`, `phx_monthly_targets`, `phx_sales_vs_target_range`, `phx_sales_vs_target_cache_token`, `phx_sales_channels_by_rep`, `phx_sales_area_trend`. Caches tagged `SALES_ACHIEVEMENT_STAMPED_CACHE_TAG`, keyed on a freshness token.
- Business rules: `sales-attribution.md`. Problems: F-SAL-011 (cache reach only). Status: Partial.

**SAL-07 · Source of Sales dashboard and the CEO BI report**
- Location: `sos-dashboard.ts` (1,680), `portal-sos-dashboard.ts` (681), `sos-bi-workbook.ts` (1,555), `sos-dashboard-export.ts`, `sos-report-delivery.ts`, `sos-region-basis.ts`; pages `/admin/field-sales/source-of-sales`, portal `source-of-sales`; routes `sos-dashboard (3: data, export, email-report)`, `source-of-sales (3)`.
- Purpose: distributor invoice analytics by distributor, channel, region, area, brick, customer and product, value and units over time, with no targets; emailed to the CEO and Super Admin once a period is fully published.
- Database: `phx_exec_sos_trend` and sibling `phx_exec_sos_*` RPCs reading `public.source_of_sales_fact_rollup` (`20261023170300_phx_exec_sos_trend_prices_each_product_once.sql:90,151`); cached 300 s under tag `sos-dashboard` as gzip base64 (`sos-dashboard.ts:575-578`, 1.5 MB cap).
- Problems: F-SAL-001. Status: Audited.

**SAL-08 · Weekly Sales, Weekly Stock, Weekly Sheet**
- Location: `src/lib/sales/weekly/` (64 files, 26.5k lines; `summary-workbook.ts` 3,031, `parser.ts` 2,688, `nsm-dsm-workbook.ts` 1,999, `service.ts` 1,961), `src/components/sales/weekly/` (several 1.5k-2.3k line files); pages `/sales/weekly(/assignments, branch-mapping, dashboard, distributor-editor, mapping, missing, missing-products, product-mapping, stock)`, `/sales/weekly-tools`, portal `weekly-sales`, `weekly-stock`, `weekly-sheet`; routes `sales/weekly (24)`.
- Database: `weekly_sales_rows`, `weekly_sales_batches` (writers must call `bumpWeeklyRowsGeneration`), weekly mapping tables; Weekly Stock cached under `WEEKLY_STOCK_CACHE_TAG`.
- Purpose: the intra-month tracker, a declared carve-out from the closing truth. Business rules: `weekly-sales.md` (BI and NSM/DSM designs password-locked; exports must match the screen; `excludeUnmapped` everywhere).
- Problems: F-SAL-007. Status: Partial (parser and workbook bodies not read).

**SAL-09 · Business Review**
- Location: `src/lib/business-review/` (38 files, 14.8k; `canonical.ts` 1,536; `pack/model.ts`, `pack/link-sections.ts`, `pack/pptx.ts`), `src/components/business-review/` (dashboard.client.tsx 1,859); pages `/business-review`, portal `business-review`; routes `business-review/pack`, `business-review/export`.
- Purpose: the live-engine review (carve-out) with PPTX and workbook pack, scope by rep, seats or company. Access: `loadReviewPortalScope` from the session, 403 on `none` (`pack/route.ts:88-101`); live for Super Admin, CEO, SFE Manager, published-only for others (`readsLiveBusinessReview`). Status: Partial.

**SAL-10 · Make It Happen**
- Location: `src/lib/sales/make-it-happen/` (12), component `make-it-happen-planner.tsx` (2,146); pages `/sales/make-it-happen`, portal `make-it-happen`; routes `make-it-happen (3)`; coach uses `createOpenAiResponseText` (`coach.ts:9,147`, one door). Status: Partial.

**SAL-11 · Territory management, area consolidation, public preview, drilldown**
- Location: `src/lib/territory-management/service.ts` (1,321), `area-consolidation.ts` (674), `preview-links.ts` (344), `src/lib/sales/territory/` (11), components 2.0k lines; pages `/sales/territory-management`, portal `territory-management`, `territory-drilldown`, `app/share/territory/[token]`; routes `territory-management (11)`, `share/territory/[token]/{filters,map}`.
- Purpose: area and brick maps, pins, mis-allocation findings, area consolidation (Super Admin only, enforced in the service), tokenised public preview. Database: `territory_preview_links`, `au.line_area_map`, `au.occupancy_history`, area and brick masters. Business rules: `org.md`, `sales-attribution.md`.
- Problems: F-SAL-006. Status: Partial.

**SAL-12 · Geo, geocoding, Google Maps**
- Location: `src/lib/geo/` (5; `arabic-place-match.ts` 349, generated neighbourhood index 696), `geocoding/locationiq.ts`, `google-maps/server.ts` (943), `browser.ts`. External: Google Places and Routes (billed), LocationIQ. Status: Partial (keys and quotas not inspected).

**SAL-13 · Customer master data (five folders, plus the directory)**
- Location: `pharmacy-master/` (352 lines), `customer-identity/` (2.0k), `customer-pharmacy-mapping/` (1.0k), `customer-360/` (4.5k), `pharmacy-search/` (2.4k), `sales/customer-directory.ts`; pages `/admin/pharmacy-master`, `/admin/customer-links(/[masterId])`, `/admin/customer-pharmacy-mapping`, `/admin/customers-database`, `/admin/pharmacy-search`, `/customer-360` (five detail routes); routes `pharmacy-master/candidates`, `customer-identity/{suggestions,decide}`, `customer-pharmacy-mapping(/[id]/decision)`, `customer-360/{export,pharmacy-matches}`.
- How the job divides (plainly):
  - `pharmacy-master` is a Phase 1, read-only, suggestion-only matcher over the marketing registers (`marketing_pharmacies`, `marketing_pharmacy_distributor_codes`, `marketing_distributors`), Super Admin and CEO only (`pharmacy-matching-service.ts:57`). Its Arabic name normaliser is also the one `pharmacy-search` imports.
  - `customer-pharmacy-mapping` is a read-only readiness view, customer-first, of marketing customer to pharmacy links, plus approve and reject actions; deliberately independent of the marketing business rules.
  - `customer-identity` (Phoenix CRM Wave 2) proposes which CRM doctors or shops in different systems are the same person or shop and records the owner's confirmation in `customer_identity_masters`, `_links`, `_rulings`, `_events`; pessimistic by design.
  - `customer-360` assembles one customer page; its sales come only from the closing (`phx_closing_customers_for_pairs`, `customer-360/server/sales.ts:2-12`); `pharmacy-matcher.ts` ties a pharmacy named on a visit to a closing customer.
  - `pharmacy-search` searches two registers, `source_of_sales_customer_map` (distributor files) and `direct_order_pharmacies` (registered in Phoenix), with a billed Google Places fallback.
  - `customer-directory` is the SoS side: one row per distributor customer from `source_of_sales_customer_directory_rollup`.
- Overlap: at least five registers of "a pharmacy" exist (SoS customer map, direct-order pharmacies, marketing pharmacies with distributor codes, CRM customers and places, identity masters), joined by code strings and fuzzy names, and at least eight independent Arabic name normalisers exist (see F-SAL-010).
- Problems: F-SAL-010. Status: Partial.

**SAL-14 · Sales–Marketing Intelligence**
- Location: `src/lib/sales-marketing-intelligence/service.ts` (866); page `/admin/sales-marketing-intelligence`. Reads the marketing ROI RPCs (`phx_marketing_roi_customer_dashboard`, `phx_marketing_roi_fast`, service lines 703, 733), a declared carve-out; applies sales scope and restricted-product stripping. Status: Partial.

**SAL-15 · Production Planner**
- Location: `src/lib/production-planning/` (23 files, 9.1k; `service.ts` 2,886, `strings.ts` 1,960 for the Arabic and English catalogues, `workbook.ts` 713, `rules.ts`, `requirements.ts`, `geometry.ts`, `costing.ts`, `reorder-sweep.ts`, `expiry-sweep.ts`), `production-planning-workspace.tsx` (3,559); pages `/admin/production-planning`, portal `production-planning`; routes `production-planning (22 handlers across plan, plans, runs, products, materials, prices, fx, settings, stock, stock/expiry, stock/move, workbook, access-grants)`; crons `production-planning-fx`, `production-planning-reorder`.
- Purpose: toll-manufacturing planner (Ivyronc and Guamusin): run geometry, bill of materials, buy list, cost in two currencies, a materials stock ledger with expiry and reorder alarms (two English emails, four fail-safe switches, four named recipients).
- Users: a named list of people (`prodplan_access_grants`), not a role. Database: `prodplan_*` tables (grants, settings, materials, formulas, prices append-only, stock, plans), quantities as BigInt micro units cast to text.
- Connections to sales and stock: none. It reads no sales table and no weekly stock; it imports only `sales-workbook-kit` for the workbook look. Its "stock" is its own materials ledger. Business rules: `production-planning.md` (89 rules).
- Access: `resolveAccessContext` then the service resolves the named-grant level (`access.ts`, `access-db.ts`); every route delegates (none carries `assertPermission` in the handler). Status: Partial (service body sampled).

**SAL-16 · Reports (organogram, vacancies, empty seats) and the export kit**
- Location: `src/lib/reports/` (17; `organogram-view-model.ts` 912, `organogram.ts` 814, `vacancies.ts` 698, `organogram-au-source.ts` 622, `empty-seats.ts` 468), `src/lib/export/` (12; `table-workbook.ts` 501, `house-xlsx-identity.ts` 299, marketing workbooks), `src/lib/reference/reference-lists.ts`; pages `/reports/vacancies(/empty-seats)`, `/admin/brick-coverage`; routes `reports/{organogram (5), vacancies}`, `exports/table`, `exports` (probation only).
- Two vacancy models by design (`docs/area-unification/vacancy-models.md`): `public.position_vacancies` (recruiting) versus `au.line_area_map.area_state` and `au.occupancy_history` (staffing as of a date). Empty seats ranks by the closing's figures only. Status: Partial.

**SAL-17 · Legacy closing-sheet import (frozen)**
- Location: `src/lib/sales/service.ts` (1,626), `import-workflow.ts`, `app/api/sales/imports (3)`; tables `sales_records` (11,267 rows kept as the H1 pay record), `sales_import_batches`, `sales_audit_logs`. The write entry is closed by `LEGACY_SALES_IMPORT_FROZEN = true` (`service.ts:1256-1278`); the read side `getSalesDashboard` now reads the closing through `dashboard-canonical.ts` (`service.ts:852-880`). Problems: F-SAL-008. Status: Audited.

## 3. Feature list

| Feature | Module | Who uses it | Where | Notes |
| --- | --- | --- | --- | --- |
| Upload monthly distributor files (validate, preview, commit) | SAL-01 | Super Admin, SFE Manager | `/sales/upload`, `/sales/import`; `api/sales/monthly-import/*` | validate, preview, commit are separate routes |
| Flat distributor sales upload (analyze, commit) | SAL-01 | admins | `api/sales/sales-upload/{analyze,commit}` | second front door |
| Source Normalizer upload and validated import | SAL-01 | admins | `/sales/normalizer`; `api/sales/normalizer/*` (15) | several sheets of one distributor are one batch |
| Accept mappings, AI mapping suggestion | SAL-01/02 | admins | `monthly-import/accept-mappings`, `ai-suggest` | AI via `runWithSalesAiFailover` |
| Distributor profile editor and template | SAL-01 | admins | `/sales/distributor-profiles`, `database-mapping/profile` | a DB-only profile row can register a distributor |
| Import coverage, missing data, diagnostics, truth check | SAL-01/04 | admins | `/sales/missing-data`, `/sales/diagnostics`, `/sales/truth-check` | truth check is manual |
| Batch void or delete, supersede | SAL-01 | admins | `monthly-import/batches/[id]` | supersede audited |
| Customer map, brick, area, product master editors and import | SAL-02 | admins | `/sales/database-mapping`, `/sales/mapping-database` | writes apply directly; audit row kept |
| Brick relocate, brick moves queue and refresh | SAL-02 | admins | `database-mapping/bricks/[key]/relocate`, `brick-moves/refresh`; cron `brick-move-drain` | 20-minute drain |
| Customer directory list, detail, channel, export | SAL-02 | Super Admin, SFE Manager | `/sales/customer-directory`; `api/sales/customer-directory/*` | six gates; El Qema masked |
| Customer mapping export, master workbook, offline lookup workbook | SAL-02 | admins | `customer-mapping/export`, `master-workbook` | |
| Attribution re-stamp, stale-period sweep | SAL-03 | system | cron `territory-restamp`, `mapping-guard-notify` | one period per call |
| Store (city) split, Office respread, bulk allocation, El Qema | SAL-03 | system | closing read path | locked rules |
| Closing matrix screen, details tab, filters | SAL-04 | Super Admin, SFE, CEO, managers | `/sales/monthly-closing`, portal `monthly-closing` | horizontal scroll locked |
| Publish, unpublish, lock, unlock a closing | SAL-04 | Super Admin | `monthly-closing/publish`, `lock` | publish emails managers, silent option exists |
| Closing publish email and deep link | SAL-04 | recipients | `monthly-closing/go` | one link, role resolved server-side |
| Publication drift board and Office drift check | SAL-04 | Super Admin | `phx_closing_drift_overview`; `scripts/check-office-allocation-drift.ts` | |
| Closing corrections, monthly dashboard | SAL-04 | admins | `/sales/closing-corrections`, `/sales/monthly-dashboard` | |
| Normal, portal, details, consolidated, premium, rep-ranking, performance-review workbooks, PDF | SAL-05 | Super Admin, SFE, portal managers | `monthly-closing/*export*` | scope and unpublished gates per route |
| Performance review screens | SAL-05 | admins, sales managers | `/sales/monthly-closing/performance-review`, portal | |
| Targets upload, template, save, breakdown, export | SAL-06 | admins | `/sales/targets`; `api/sales/targets/*` | upload emails each team (no figure) |
| Sales vs Target, regional level, channel split | SAL-06 | admins, managers, reps | `/sales/vs-target`, portal `sales-vs-target` | |
| Rankings and rank badge | SAL-06 | managers, reps | `/sales/rankings`, portal | |
| Source of Sales dashboard, export, emailed report | SAL-07 | admins, portal roles, CEO | `/admin/field-sales/source-of-sales`, portal `source-of-sales`; `sos-dashboard/*` | fact_rollup path |
| Weekly sales dashboards, upload, mapping, missing, stock, assignments | SAL-08 | admins, managers | `/sales/weekly/*`, portal `weekly-*` | upload email CCs line managers |
| Weekly summary and NSM/DSM workbooks | SAL-08 | admins, managers | `api/sales/weekly/summary-export`, `nsm-dsm-export` | password-locked designs |
| Business Review screens, pack (PPTX), export | SAL-09 | CEO, Super Admin, SFE, managers by scope | `/business-review`, portal; `business-review/{pack,export}` | |
| Make It Happen planner, coach, export | SAL-10 | managers, reps | `/sales/make-it-happen`, portal | |
| Territory maps, pins, mis-allocation findings, scope and filters | SAL-11 | admins, portal managers | `/sales/territory-management`, portal; `territory-management/*` | |
| Area consolidation (list, apply, revert) | SAL-11 | Super Admin | `territory-management/area-consolidation/*` | access in service |
| Public territory preview link (mint, revoke, open) | SAL-11 | Super Admin mints; anyone with the link views | `app/share/territory/[token]` | no login, no passcode, 14-day default expiry |
| Territory drilldown | SAL-11 | managers | portal `territory-drilldown` | |
| Pharmacy Search (name, code, distributor, nearby hospitals) | SAL-13 | admins | `/admin/pharmacy-search` | billed Places fallback |
| Pharmacy Master candidates | SAL-13 | Super Admin, CEO | `/admin/pharmacy-master` | read-only |
| Customer identity suggestions and decisions | SAL-13 | Super Admin | `/admin/customer-links`; `customer-identity/*` | |
| Customer pharmacy mapping readiness and decision | SAL-13 | Super Admin | `/admin/customer-pharmacy-mapping` | |
| Customer 360 pages, export, pharmacy matches | SAL-13 | sales read | `/customer-360/*`; `customer-360/*` | closing-based |
| Sales-Marketing Intelligence dashboard | SAL-14 | admins | `/admin/sales-marketing-intelligence` | ROI carve-out |
| Production plan, runs, materials, prices, FX, stock, workbook, access grants | SAL-15 | named people | `/admin/production-planning`, portal; `production-planning/*` | |
| Reorder and expiry alarm emails, FX refresh | SAL-15 | four named recipients | crons `production-planning-reorder`, `production-planning-fx` | four switches |
| Organogram view and exports, vacancy report, empty seats | SAL-16 | HR, admins, named managers | `/reports/vacancies(/empty-seats)`; `reports/organogram/*` | |
| Generic table export | SAL-16 | any logged-in admin | `POST api/exports/table` | 10 per minute per person |
| Legacy closing-sheet queue (approve, reject, replace) | SAL-17 | admins | `api/sales/imports/*` | new uploads refused (410) |

## 4. Findings

**F-SAL-001 · High · Architecture / Integration · VERIFIED (raised from LIKELY on 19 November 2026)**
- **19 November 2026 — measured.** October 2026 and September 2026 were compared area by area in
  production. Line totals agree to the piastre. But 2,402,854 EGP of October's 14,710,556 (16.3%) shows in
  a different area on the Source of Sales dashboard than in the published closing: 41.4% of Pedia, 40.7% of
  Anti Infective and 5.0% of CNS. September: 9.0%. Pedia Qalubeya shows 1,153,322 against 73,405 in the
  closing (El Qema), and two Pedia areas show negative sales on the dashboard. The causes are El Qema
  (about half), EPDA rule 2 (about 30%), the CNS Office respread at read time with the owner's October
  exception (about 20%), and the city split. CNS Cairo East 2 in October (−130,657) is not explained by
  any rule. The nightly truth check added by #388 adds the closing's store split to its Source of Sales
  side on purpose, so it cannot see this gap. Full figures:
  `PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`, section 8.
- Files: `src/lib/sales/sos-dashboard.ts:1-9,575-578`; `supabase/migrations/20261023170300_phx_exec_sos_trend_prices_each_product_once.sql:90,151`; `src/lib/sales/sos-report-delivery.ts:23,110`; `src/lib/sales/sos-bi-workbook.ts:21`; `src/lib/crm/brick-coverage.ts:5,261`; `src/lib/market-awareness/tracking.ts:20`; `src/lib/sales/sales-truth-report.ts:1-20`; `app/api/cron/` (no truth-check cron).
- Description: the monthly closing is the declared single source, but five readers compute sales from `source_of_sales_fact_rollup` instead of the closing's distributor-product rollup: the Source of Sales dashboard (admin and portal), the CEO and Super Admin BI workbook that is emailed when every line of a period is published, the CRM brick coverage board (units), and market-awareness tracking. The SoS dashboard states it is "NOT the closing-sheet/targets pipeline" and applies no city split, Office respread, bulk allocation or El Qema distribution, so its area, region and brick totals can differ from the published closing for the same month, while its company total is meant to agree.
- Evidence: the header comment and RPC names in `sos-dashboard.ts`; `from public.source_of_sales_fact_rollup` in the RPC; `getSosDashboard` called by the report delivery; the truth check compares SoS to the closing "areas untouched" and is run only from a page, `app/api/sales/truth-check/route.ts`, and `scripts/check-sales-truth.ts`, with no scheduled run (cron folder listing). The email to the CEO therefore carries a figure the closing does not print at area level.
- Root cause: the SoS analytics predate the closing's allocation rules and were left as a separate read.
- Impact: a manager can see two different area numbers for the same published month on two screens, and the CEO's emailed workbook may not match the closing he reads. Not confirmed numerically here.
- Fix: decide per reader whether it is a declared carve-out (record it beside the three existing ones) or must read the closing; at minimum label the SoS and BI area figures as "before allocation", and schedule the truth check with an alarm.
- Side effects: relabelling touches the portal wording rules (`sos-portal-words.ts`). Complexity: Medium (label and schedule) to High (re-source).
- Acceptance: for a published month, every area figure on SoS dashboard, the BI workbook and the closing agree or the screen says why; the truth check runs on a clock and alerts on a non-zero difference.
- Tests: a reconciliation test of SoS area totals against `phx_closing_distributor_product` after allocation; a cron registration test.
- To confirm: run the truth check on production for September and October 2026.

**F-SAL-002 · Medium · Reliability · VERIFIED**
- Files: `src/lib/sales/sales-upload.ts:569-584,637-640`; `src/lib/sales/normalizer/multi-file.ts:86-90`; `src/lib/sales/upload-validation.ts:623`.
- Description: each upload computes a SHA-256 digest and row, quantity and value fingerprint, but only to refuse "the same sheet twice" inside one multi-file upload. The digest is never stored on the batch. Across uploads, protection is "a validated sheet for this distributor and period already exists", so an identical file uploaded under a different month, or after the first is deleted and re-created under another distributor code, is not detected by content.
- Evidence: no persisted digest column found in the batch writers; the owner's own rules record IS-S 2026-04 and 2026-05 as the same file (`sales-imports.md`), which is the incident this gap allows.
- Impact: a doubled month stays possible until someone notices; it is currently handled by hand.
- Fix: store the file digest and fingerprint on `source_of_sales_import_batches` and warn (not block) on an identical digest in any other period or distributor.
- Complexity: Low to Medium. Acceptance: re-uploading a stored file under another month shows a named warning. Tests: duplicate-digest test per front door.

**F-SAL-003 · Medium · Architecture · VERIFIED**
- Files: `src/lib/sales/sales-upload.ts`, `src/lib/sales/normalizer/service.ts`, `src/lib/sales/monthly-distributor-import.ts`; rule text in `.claude/rules/sales-imports.md` (EPDA deduction, first bullet).
- Description: three ingestion pipelines write the same batch and row tables (flat upload, Source Normalizer, monthly engine), and the EPDA deduction rule has to be called from "BOTH `persistNormalizedBatch` and `persistDistributorSalesUpload`". A new money rule added to one persist path and not the other silently changes only some uploads. The "two readings" refusal is likewise kept in three places ("the monthly engine, the weekly parser and the old flat upload alike").
- Impact: drift between paths on any future rule. Fix: one persist function with the money rules, called by all three. Complexity: High. Tests: one parity test that stores the same sheet through each door and compares rows.

**F-SAL-004 · Medium · Performance · VERIFIED**
- Files: `src/lib/sales/normalizer/mapping.ts:250-252` (one `sos_backfill_import_rows_from_customer_map` RPC per saved row inside `for (const row of rows)`); `src/lib/sales/normalizer/customer-map.ts:754-764` (one `writeMappingAudit` per correction) and `:830-835` (one `sos_reconcile_import_rows_from_customer_map` RPC per correction, up to 2,000 sequential re-points).
- Description: query-in-loop on the mapping save and address heal paths. The 2,000-call loop is documented and made safe (each correction queues its files as it lands), but the latency is linear in the number of corrections inside a request.
- Impact: a large mapping save can approach the request time limit; failure part-way leaves a partly healed state that the queue completes later. Fix: batch the RPC and the audit insert (array arguments, set-based). Complexity: Medium. Acceptance: a 2,000-correction heal runs in a bounded number of round trips. Tests: loop-count test with a fake client.

**F-SAL-005 · Medium · Database · LIKELY**
- Files: migrations creating `sos_rows_directory_covering_idx`, `sos_rows_period_value_cover_idx`, `sos_smi_valid_period_line_region_idx`, `sos_smi_fallback_brick_idx`, `sos_smi_exact_customer_idx`, `sos_rows_roi_attribution_idx`, `sos_rows_period_idx`, `sos_rows_dist_client_idx`, `sos_rows_region_area_brick_idx`, `source_of_sales_import_rows_batch_id_idx`, `_area_idx`, `_brick_idx` (all on `source_of_sales_import_rows`).
- Description: about twelve indexes on the largest import fact table, several with wide INCLUDE lists and several overlapping (`..._batch_id_idx` is a prefix of the covering batch index; `sos_rows_period_idx` is a prefix of the period covering index). Every import write and every re-point pays for all of them.
- Impact: slower uploads, re-points and brick moves, and larger storage. Not measured. To confirm: `pg_stat_user_indexes` scan counts on production. Fix: drop unused or prefix-redundant indexes after measuring. Complexity: Low. Tests: none; verify query plans of the closing and SoS RPCs afterwards.

**F-SAL-006 · Low · Security · LIKELY**
- Files: `src/lib/territory-management/preview-links.ts:108-116`; `app/api/share/territory/[token]/map/route.ts`, `.../filters/route.ts`; `app/share/territory/[token]/page.tsx`.
- Description: the public preview token (32 random bytes) is stored in clear in `territory_preview_links.token` and used as the lookup key, and the two unauthenticated routes carry no rate limit (no limiter call in either handler). The design (no passcode, mandatory expiry, frozen area list, projected response, no-index headers) is deliberate and well contained.
- Impact: a database read leak or backup exposure yields live links until expiry; each request costs a database read with no throttle. Fix: store a hash of the token and compare hashes; add a per-IP limiter. Complexity: Low. Tests: hash lookup test; limiter test.

**F-SAL-007 · Medium · Code quality · VERIFIED**
- Files and sizes: `src/lib/sales/monthly-distributor-import.ts` 4,937; `monthly-closing-export.ts` 4,219 (frozen by owner); `closing-engine-fill.ts` 4,117; `closing-rep-ranking-workbook.ts` 2,177; `closing-engine-template-generated.ts` 2,085 (generated); `store-sales-city-split.ts` 1,867; `sos-dashboard.ts` 1,680; `service.ts` 1,626 (mostly legacy); `weekly/summary-workbook.ts` 3,031; `weekly/parser.ts` 2,688; `weekly/nsm-dsm-workbook.ts` 1,999; `production-planning/service.ts` 2,886; `production-planning-workspace.tsx` 3,559; `weekly-upload-workspace.tsx` 2,280; `make-it-happen-planner.tsx` 2,146; `business-review/dashboard.client.tsx` 1,859.
- Description: many files above 1,500 lines mixing parsing, persistence, validation and rendering; 44 files under `src/lib/sales` import ExcelJS while only 17 import the shared `sales-workbook-kit.ts` (300 lines). Several builders keep their own look by owner decision (premium closing, locked weekly designs), so part of this is intended; the rest is unshared helper code.
- Impact: review and change risk on the highest-stakes code. Fix: split along the seams the files already name (parse, persist, report); move shared cell and style helpers into the kit where no locked look is involved. Complexity: High. Tests: the pinned closing tests already exist; add file-level characterisation before splitting.

**F-SAL-008 · Medium · Code quality · VERIFIED**
- Files: `src/lib/sales/service.ts` (1,626 lines; `createSalesImport` 1,279-1,400, `replaceSalesBatch` 1,498, `deleteSalesBatch` 1,584), `import-workflow.ts`, `app/api/sales/imports/*`; `src/lib/sales/service.ts:1256-1278` (freeze flag).
- Description: the legacy closing-sheet import is closed to new writes by a constant, but its write functions, queue routes, pages and the `sales_records` and `sales_import_batches` readers remain (11,267 rows kept as the H1 pay record). `getSalesDashboard` in the same file now reads the closing, so the file mixes live and dead code.
- Impact: a reader cannot tell which parts are live; a reopened flag would write to a table no surface reads. Fix: move the live reads to a small module, archive the rest. Complexity: Medium. Tests: confirm no route reaches the dead writers.

**F-SAL-009 · Medium · Integration · LIKELY**
- Files: `src/lib/sales/monthly-closing-publication.ts` (publish and unpublish blocks); `src/lib/dashboard/invalidation.ts:339-360`.
- Description: publish and unpublish invalidate four cache families (store split, CRM daily forecast, achievement-stamped, Customer 360) but not the Weekly Stock cache, the Source of Sales dashboard cache (tag `sos-dashboard`, 300 s), or any email or portal snapshot. The SoS dashboard keeps unpublished months out because its period list is gated per request before the cached RPC (`sos-dashboard.ts:681-703`), so no leak was found; the remaining exposure is staleness of up to the cache lifetime after an unpublish on any reader that keys only on inputs.
- Impact: low in practice. To confirm: list every tag with `revalidate` against the publication change. Fix: one `onClosingPublicationChanged` helper that fires every tag. Complexity: Low.

**F-SAL-010 · Medium · Architecture · VERIFIED**
- Files: `src/lib/pharmacy-master/pharmacy-matching.ts:51` (`normalizeArabicPharmacyName`), `src/lib/geo/arabic-name-key.ts:125` (`placeNameKey`), `src/lib/geo/egypt-locations.ts:19` (`normalizeArabic`), `src/lib/sales/weekly/governorates.ts:100` (`normalizeArabic`), `src/lib/crm/campaign-contact-match.ts:79` (`normalizeContactName`), `src/lib/phoenix-crm/server/list.ts:1124` (`normalizePharmacyName`), `src/lib/phoenix-crm/google-place-rules.ts:101` (`normalizeName`), `src/lib/phoenix-crm/dictation-correct.ts:87-97`, `src/lib/reports/organogram-view-model.ts:136`.
- Description: at least nine separate Arabic and name folding functions, three of them for pharmacies. The customer master is split over `pharmacy-master` (marketing only), `customer-pharmacy-mapping` (marketing links), `customer-identity` (CRM links), `customer-360` (closing view), `pharmacy-search` (SoS map and direct-order registers) and the SoS customer map, each matching by its own rule. `pharmacy-search` borrows the normaliser from `pharmacy-master`, and `customer-identity` imports `matchedStoreKeywords` from `sales/customer-channel`.
- Impact: the same pharmacy can fold to different keys in different screens, so a match offered in one place is missed in another. Fix: one `src/lib/customer-master/` name-key module (keep each caller's tests), and one written ownership note for the five folders. Complexity: Medium. Tests: a fixture of 50 real name variants asserted identical across callers.

**F-SAL-011 · Low · Reliability · VERIFIED on 19 November (UNVERIFIED at the audit)**
- Files: `src/lib/sales/vs-target.ts:466-518`, `vs-target-page.ts:499-530`, `business-review/service.ts:184-194`.
- Description: three caches key on the achievement freshness stamp and one tag; the code documents that `unstable_cache` does not dedupe a miss, so concurrent readers can recompute the same heavy month. A fan-out limiter exists (`closing-load-gate.ts`, 4 at once). Needs production timings to say whether it bites. Fix: none until measured.
- **19 November 2026 — Real, and fixed after it caused an outage (#542).** At 17:52 Cairo on 18 November, 133 sales-versus-target calls in 18 seconds used up the database's API connections, and sign-in, the employee list and the error log answered 504. #542 caps the calls at 4 per process (`src/lib/sales/vs-target.ts:249-265`). Since 1 November the function ran 10,383 times, mean 292 ms, worst 4.9 seconds. The audit rated it too low; it is Low after the fix. The deploy of #542 was not read.

**F-SAL-012 · Low · Code quality · VERIFIED**
- File: `app/api/cron/mapping-guard-notify/route.ts:14-25`.
- Description: the route that runs the attribution freshness sweep is still named for the retired Mapping Guard alert, and the dead man's switch slug is `phoenix-mapping-guard-notify`; the file documents that the path stays because the external clock calls it. Naming debt only; a reader looking for the freshness job will not find it by name. Fix: add an alias route and rename after the clock is moved.

**F-SAL-013 · Low · Code quality · VERIFIED**
- Files: the 106 mutating handlers under the audited API groups; a scan listed many that (for example `app/api/sales/monthly-closing/publish/route.ts`, `lock/route.ts`, `database-mapping/[master]/route.ts`) do not call `assertSameOriginMutation` themselves.
- Description: same-origin enforcement is global in `proxy.ts`, so this is not an exposure; but the codebase mixes per-route and global enforcement, so a route moved out of the proxy matcher would lose it unnoticed. Fix: one test asserting the proxy matcher covers `/api/sales` and `/api/production-planning`. Complexity: Low.

**F-SAL-014 · Low · UX / Functional · VERIFIED on 19 November (UNVERIFIED at the audit)**
- Description: Production Planner choice of language is per browser in `localStorage` while the stored committed plan title is always Arabic; both are owner rules. Not a defect; recorded only so the matrix keeps the behaviour. No action.
- **19 November 2026 — Verified as described; not a defect.** Both halves are owner rules: the language is remembered per browser (`production-planning-workspace.tsx:372-420`; `.claude/rules/production-planning.md:34`), and a committed plan's title is always stored in Arabic (`src/lib/production-planning/service.ts:2603`; the same rules file, line 62). Kept as a preservation note so no one “fixes” it.

(No Critical finding. No sales-data read without a scope check was found among the routes opened; see section 6.)

## 5. Cross-module integrations

| Source → Destination | Shared information | Trigger | Expected result | Implementation | Failure scenarios | Consistency risk | Authorization boundary |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Import (SAL-01) → Rollups (SAL-03) | batch rows, brick, area, region | commit of a validated batch | fact, channel, distributor-product and directory rollups rebuilt | `phx_refresh_sos_*` RPCs under per-batch advisory locks | an RPC returns an error object (never throws); mapping save queues the file for the 20-minute drain (`mapping.ts:302-310`) | rollup lags rows until drain | `sales:import` |
| Mapping (SAL-02) → Attribution (SAL-03) | customer to brick | map or brick move | history re-pointed, store-split net rebuilt | `sos_reconcile_*`, `sos_relocate_brick`, cron `brick-move-drain` | file touching a locked month left whole (`sos_import_batch_touches_locked_closing`) | unpublished months in a locked file stay stale | `sales:import` |
| Attribution (SAL-03) → Closing (SAL-04) | area credit, split net, seat as-of | every closing read | one figure per cell | `au.f_monthly_achievement`, `phx_monthly_achievement` | stale precomputed rollup after a mapping change; sweep every few minutes | until the sweep runs, reads recompute | none (data layer) |
| Closing (SAL-04) → Targets/Rankings/KPIs (SAL-06) | achievement rows, published keys | read | sales vs target, ranks, portal cards | `loadAchievementRange`, `loadPublishedPeriodKeys` | per-month cache miss storms (F-SAL-011) | none found | scope via `resolveSalesAccessScope` |
| Closing → Employee portal, Spotlight, Incentives, Employee 360, CRM brick report, Customer 360 | achievement and brick sales | read | one truth | `src/lib/{employee-portal,spotlight,incentives,employee-360,phoenix-crm/server,customer-360}` import `monthly-targets`, `vs-target`, `closing-brick-sales` | none found | the CRM brick coverage board (not report) reads the other rollup (F-SAL-001) | viewer scope |
| Publish (SAL-04) → caches, email, CEO report | publication row | publish | manager email, CEO BI report when all lines published | `publishClosing`; `sos-report-delivery.ts` daily check | notification failure is logged, never fails publish | BI report built from fact_rollup (F-SAL-001) | Super Admin |
| Territory (SAL-11) → Attribution | seat, area, brick changes | HR seat transfer, brick move | next restamp credits the new holder as of month | `au.transfer_occupant`, cron `territory-restamp` (one period per call, published periods refused) | published month refuses restamp by design | unpublished months move with the map | Super Admin edits |
| Customer master (SAL-13) ↔ Marketing and CRM | pharmacy codes, identity links | validation, nightly code sync | one customer, one pharmacy | `marketing-pharmacy-code-sync` cron; `customer_identity_*` | name folding differs (F-SAL-010) | duplicated registers | per module |
| Production Planning (SAL-15) → Email, FX | stock alarms, FX rate | crons | named four recipients only after four switches | `reorder-sweep.ts`, `expiry-sweep.ts` | switches closed by default | none | named grants |

## 6. End-to-end workflows

**A. Distributor file to published number.** Hops with the function and table at each:
1. Actor (SFE Manager or Super Admin) opens `/sales/upload` or the Normalizer; `POST api/sales/monthly-import/validate` then `commit` (or `normalizer/import`, `sales-upload/commit`). Recognition by profile (`profileForWorkbook`, `listMergedDistributorProfiles`), header folding, period detection.
2. Normalise: parser per distributor → coded rows → `upload-validation.ts` (a number with two readings refused; period already imported refused, `:623`).
3. Persist: `persistNormalizedBatch` or `persistDistributorSalesUpload` → writes `source_of_sales_import_batches`, `_import_rows` (from October the EPDA deduction is applied here, `import-epda-bonus-deduction.ts`), supersedes the previous batch (`finalizeSosBatchAndAuditSupersede`).
4. Customer and pharmacy mapping: `source_of_sales_customer_map` resolves brick, area, region (`resolveBrick`: direct id, owner ruling, address, label, stored map); unmapped customers surface in Missing Data, the Normalizer unmapped list and the coverage report; AI suggestion through `normalizer/ai-suggest.ts` on `runWithSalesAiFailover`.
5. Rollups: `phx_refresh_sos_fact_rollup`, `_channel_rollup`, `_distributor_product_rollup`, `_customer_directory_rollup`, `_import_summaries` (advisory-locked, 120 s timeout).
6. Territory attribution: `au.f_refresh_monthly_attribution` per period (cron `territory-restamp`, freshness sweep) using `au.f_line_area_map_asof` and `au.f_seat_occupant_asof`; writes `au.monthly_attribution_rollup` and `au.monthly_store_split_net`.
7. Closing engine: `phx_monthly_achievement` and `phx_closing_*` read the distributor-product rollup, apply city split, Office respread (locked rule), bulk allocation, El Qema, area merges, period prices.
8. Publish: Super Admin `POST monthly-closing/publish` → `assertClosingPeriodComplete` (never in the month covered) → `assertStoreSplitCurrentBeforePublish` → upsert `monthly_closing_publications` (trigger takes the snapshot and freezes the line) → cache invalidation → email to managers (best effort).
9. Readers: closing matrix, Sales vs Target, rankings, portal, Spotlight, incentives, Employee 360, Customer 360, Business Review (live engine), exports. Parallel reader on the other rollup: SoS dashboard, CEO BI workbook, CRM brick board (F-SAL-001).

**B. Reopen a month.** Unpublish stamps the row (never deletes), leaves the lock; release of the freeze is `unlockClosing`, Super Admin with a reason. Republish revives the row without rewriting the baseline.

**C. Targets.** Upload workbook (`targets/upload`) → `phx_upsert_monthly_targets` into `au.monthly_targets` (value stored, so price changes need new targets) → team email without figures → Sales vs Target reads live.

**D. Territory change.** HR seat transfer or hire (`au.transfer_occupant`, `au.hire_into_seat`) updates `au.occupancy_history` and `area_state`; attribution restamp assigns the as-of-month holder; the organogram reads the seat model directly.

**E. Public territory preview.** Super Admin mints a link (area list frozen, expiry default 14 days) → anyone opens `app/share/territory/[token]` → routes verify the token and intersect the area code with the frozen list.

**F. Production plan.** Named user edits settings and materials, saves a draft (recomputed live) or commits (freezes geometry, overage and rate) → workbook export carries formulas → alarm emails only when armed.

## 7. Duplicated or conflicting business rules

- Sales value by area: closing engine versus `phx_exec_sos_*` over fact_rollup (F-SAL-001).
- EPDA deduction, "two readings" refusal and period-already-imported check: implemented per front door (F-SAL-003).
- Pharmacy and Arabic name folding: nine functions (F-SAL-010).
- Vacancy: two models by design, `position_vacancies` versus `au.line_area_map.area_state` (`docs/area-unification/vacancy-models.md`); a reconciliation view `au_v_employee_seat_drift` is the check.
- Lock versus publication: two switches no code pairs, except a publish trigger that freezes; the bulk repair script reads both (`published-month-guard.ts`, used only by `scripts/reconcile-month-customer-map.ts` and `data-reset.ts`), while the in-app map writes rely on the database lock function.
- Closing period gate: the closing golden rule is in `closing-period-gate.ts` and `unpublishClosing` is deliberately ungated.

## 8. Owner-locked — decision records

- Jan–Jun 2026 carry no publication row, so the freeze trigger does not protect them and only the owner's word stops a repair there (`sales-closing.md`, "A published month is never changed"). The in-app customer-map writes protect months through the lock function, not through publication, so an unlocked, unpublished January–June can be re-pointed by a mapping save. Recorded as the owner's own risk statement; no reversal proposed.
- A committed Office batch keeps its upload-moment shares unless re-read time respread applies (January 2026 onward, CNS only); the earlier months' committed spread is drifted by the amounts the rule file records.
- El Qema is hidden from everyone but Super Admin; the standard workbook prints its money under an unnamed line. Intended.
- Cairo Pedia empty seats are neglected by the owner and are not recorded as a gap.
- The old closing export is frozen and the premium workbook keeps its own look; weekly BI and NSM/DSM designs are password-locked. The size and duplication in F-SAL-007 respects these.

## 9. Not inspected, and why

- SQL bodies of `au.f_monthly_achievement`, the city-split and respread functions, and the `phx_closing_*` and `phx_exec_sos_*` family beyond the headers and index lists (needs a read of the latest migration of each, or live `pg_proc`).
- Per-distributor parsers and per-line profile definitions in `monthly-distributor-import.ts`, `normalizer/`, and `weekly/parser.ts`; the `weekly` sub-folder beyond headers.
- Row-level security and grants on the sales tables (needs database access; no query was run).
- Index usage and table sizes (needs `pg_stat_user_indexes` and row counts on production).
- Numeric agreement between SoS dashboard and the closing for a real month (needs a run of the truth check).
- Component rendering, fits-the-screen and square-edge measurements (needs a browser).
- The `phoenix-crm` module's own use of sales data beyond the three imports cited, and the `marketing` module's pharmacy-code resolver (other clusters).
- Google Maps, LocationIQ and AI provider configuration, quotas and keys (no `.env` read).
- Cron-job.org schedule definitions for the sales jobs (outside the repository).
