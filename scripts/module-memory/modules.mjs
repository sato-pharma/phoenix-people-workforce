// THE MODULE MAP — the single definition every part of module memory reads.
//
// WHAT MODULE MEMORY IS (owner-approved 2026-10-02; account: docs/module-memory.md)
// The auto-loaded rulebook (AGENTS.md + the MEMORY.md index) has a hard ceiling, so every new
// rule pushed an old one out of sight. Module memory moves each module's rules and memory notes
// into `.claude/rules/<id>.md`. Claude Code loads that file BY ITSELF the moment a session reads a
// file matching its `paths:` globs (proven on 2.1.284, 2026-10-02: no file read -> not loaded;
// another module's file -> not loaded; this module's file -> loaded). Work that never reads a file
// (a question, a database query, a shell `cat`) is covered by `.claude/hooks/module-memory-injector.mjs`,
// which matches `keywords` against the prompt and `keywords`/`tables` against tool input.
//
// WHO READS THIS FILE
//   scripts/module-memory/build.mjs   writes each rules file's frontmatter and notes block
//   .claude/hooks/module-memory-injector.mjs   keyword / table / path matching
//   scripts/module-memory/fold.mjs    files new inbox notes under a module
//   tests/module-memory.test.ts       proves the map, the files and the assignments agree
//
// GLOBS are matched against repo-relative paths with forward slashes: `**` crosses folders, `*`
// does not, `{a,b}` is an alternative. Never write a route group's parentheses — `(admin)` is a
// glob GROUP, not a literal; `app/**/payroll/**` reaches app/(admin)/payroll and its siblings.
// Every glob must match at least one tracked file (the test refuses a dead one).
//
// KEYWORDS are matched case-insensitively as whole words against the owner's message and against
// shell commands. Keep them SPECIFIC: a generic word ("area", "target", "report") would load a
// module into every session for nothing.

import fs from "node:fs";
import { fileURLToPath } from "node:url";

/** @typedef {{ id: string, title: string, scope: string, globs: string[], keywords: string[], tables: string[], continues?: string }} MemoryModule */

/**
 * The hand-written modules. The memory fold adds CONTINUATION modules after them (see
 * `CONTINUATIONS_FILE` below) — never edit this list to make room for a big module.
 * @type {MemoryModule[]}
 */
const HAND_MODULES = [
  {
    id: "payroll",
    title: "Payroll, salaries and deductions",
    scope: "Salary runs and batches, the automated payroll, payslips, deductions, statutory figures, finance exports.",
    globs: [
      // `dispute-center` and `disputes` belong here: this module holds the Dispute Center's rules
      // (its three outcomes, the refund into Other Additions, the charge basis), and until
      // 2026-10-09 no module's globs matched those folders at all — so a session editing the money
      // path of a dispute loaded no module memory while the rules for it sat in this file.
      "src/lib/{payroll,automated-payroll,deductions,daily-deductions,finance,reconciliation,calculator,dispute-center}/**",
      "src/components/{payroll,automated-payroll,disputes}/**",
      "app/**/{payroll,automated-payroll,m-payroll,payroll-copilot,payroll-management,payslips-center,payslips,daily-deductions,deductions,finance-command-center,disputes}/**",
      "tests/*{payroll,payslip,salary,deduction,statutory,dispute}*",
      "supabase/migrations/*{payroll,salary,payslip,deduction}*",
    ],
    keywords: ["payroll", "salary", "salaries", "payslip", "payslips", "deduction", "deductions", "net pay", "gross pay", "basic salary", "social insurance", "salary batch", "مرتب", "مرتبات", "رواتب"],
    tables: ["salary_records", "salary_batches", "automated_payroll", "payroll_", "payslip", "deduction"],
  },
  // 🔴 SPLIT 2026-10-12, FOR THE REASON `phoenix-crm-approvals` BELOW RECORDS: `payroll` reached 32
  // rules and its injected pointer measured 4,067 bytes against the 4,000-byte margin
  // `tests/module-memory.test.ts` holds, the moment the weekly-plan-is-never-coverage rule landed. The
  // DISPUTE family is the clean cut: the Dispute Center has its own folders, its own three outcomes and
  // its own charge rule, and none of its rules are read while editing a deduction connector. `payroll`
  // KEEPS EVERY GLOB IT HAD, so a dispute file loads the PAIR and nothing that used to arrive stops
  // arriving. The file itself was nowhere near its 72,000-byte cap — two different limits, and this is
  // the small one.
  {
    id: "payroll-disputes",
    title: "Payroll — disputes and the Dispute Center",
    scope: "An employee's dispute of a deduction: where it is decided, what a decision charges, the case briefing, and which disputes each side still sees.",
    globs: [
      "src/lib/dispute-center/**",
      "src/components/disputes/**",
      "app/**/disputes/**",
      "tests/*dispute*",
    ],
    keywords: ["dispute", "dispute center", "disputed deduction", "case briefing", "accept the dispute", "reject the dispute", "refund the deduction", "اعتراض"],
    tables: ["deduction_disputes", "dispute_"],
  },
  // 🔴 SPLIT, 2026-11-13, FOR THE REASON `phoenix-crm-approvals` RECORDS: `payroll` measured a 4,062-byte
  // pointer against the 4,000 margin once the download record (REC-054) and the bank-file guard (F-PAY-016)
  // landed the same day. The files that LEAVE the system — the run sheet, the finance sheet, the FAB and CIB
  // bank files — and the record each download writes are one family, so their rules move together.
  // `payroll` KEEPS EVERY GLOB IT HAD, so an automated-payroll file still loads it, and loads this one too.
  {
    id: "payroll-files",
    title: "Payroll — the files that leave, and their download record",
    scope: "The run sheet, the finance sheet and the FAB and CIB bank files: who may take them, the row each download writes, the hourly limit, the download history, and cancelling a run after a file left.",
    globs: [
      "src/lib/automated-payroll/{download-log,bank-file-downloads}.ts",
      "src/components/automated-payroll/download-history-panel.tsx",
      "app/api/automated-payroll/runs/*/{downloads,cancel}/**",
      "tests/{payroll-download-log,automated-payroll-bank-file-download-guard}*",
    ],
    keywords: ["bank file", "fab file", "cib file", "finance sheet", "run sheet", "payroll download", "download history", "salary transfer file"],
    tables: [],
  },
  // 🔴 SPLIT 2026-11-13, FOR THE REASON `phoenix-crm-approvals` BELOW RECORDS: `payroll` reached 33
  // rules and its injected pointer measured 4,118 bytes against the 4,000-byte margin
  // `tests/module-memory.test.ts` holds, the moment the late-expense carry rule (REC-029) landed. The
  // AUTOMATED PAYROLL RUN is the clean cut: the wizard has its own folders, and its rules — Part 1 and
  // Part 2, the held record, publish and the Part 2 stamp, the run sheets and bank files, the drift
  // check, the expense carry — are read while editing the run, not a deduction connector. 18 rules and
  // 16 notes move; `payroll` keeps 15 rules. `payroll` KEEPS EVERY GLOB IT HAD, so an automated-payroll
  // file loads the PAIR and nothing that used to arrive stops arriving. The file itself was nowhere near
  // its 72,000-byte cap — two different limits, and this is the small one.
  {
    id: "payroll-automated",
    title: "Payroll — the automated payroll run",
    scope: "The Automated Payroll wizard: Part 1 and Part 2, the held record and its release, publish and the Part 2 stamp, the run sheets and bank files, the module-drift check, the expense reconciliation and the late-expense carry.",
    globs: [
      "src/lib/automated-payroll/**",
      "src/components/automated-payroll/**",
      "app/**/automated-payroll/**",
      "tests/*automated-payroll*",
    ],
    keywords: ["automated payroll", "payroll wizard", "part 1 confirm", "part 2 confirm", "part 2 stamp", "held salary release", "bank file", "bank transfer file", "module drift", "late expense", "carry forward"],
    tables: ["automated_payroll"],
  },
  // ── The sales area is THREE modules, and the split is deliberately LOPSIDED ──
  //
  // One file held all of it until 2026-10-02, when it reached 87% of MODULE_FILE_MAX_BYTES. The cap
  // is not cosmetic: crossing it fails `build.mjs --check` inside the required `validate` job, so
  // the next closing note would have turned somebody else's PR red in a place nobody would think to
  // look. Sales is also the fastest-growing area in this repo, so one file was always going to lose.
  //
  // 🔴 `sales-closing` KEEPS the broad `src/lib/sales/*` glob on purpose, and the other two ADD to
  // it rather than carve it up. Touch an ingestion or an attribution file and you get the closing
  // rules TOO — because the closing golden rules (the published month is the only sales truth, never
  // correct an announced month, the Office and El Qema splits) govern what those files are allowed
  // to produce. The narrow modules only mean the reverse is no longer true: editing the closing
  // engine no longer drags in every upload-parser and brick-mapping note. Splitting the broad glob
  // between them would be the obvious-looking tidy-up and would silently drop a money rule from the
  // sessions that most need it.
  {
    id: "sales-closing",
    title: "Monthly Closing, the Office and El Qema money rules, the Business Review",
    scope: "The monthly closing engine and its exports, publication and locks, corrections, the store split, the Office allocation and El Qema/city rules, product prices, the Business Review. Source of Sales ingestion is `sales-imports`; attribution, targets and bricks are `sales-attribution`.",
    globs: [
      "src/lib/sales/*",
      "src/lib/sales/make-it-happen/**",
      "src/lib/business-review/**",
      "src/components/{sales,business-review}/**",
      "app/**/{sales,monthly-closing,sales-vs-target,dsms-performance,med-reps-performance,team-performance,make-it-happen,business-review}/**",
      "tests/*{closing,qema,office-golden,city-split,business-review,rankings}*",
      "supabase/migrations/*{closing,store_split}*",
    ],
    keywords: ["monthly closing", "closing", "el qema", "qema", "office rule", "city rule", "business review", "factory price", "تقفيل", "مبيعات"],
    tables: ["phx_closing", "phx_monthly", "monthly_closing"],
  },
  // 🔴 SPLIT 2026-12-19, FOR THE FILE: `.claude/rules/sales-closing.md` measured 34,247 bytes against the 40,000
  // `MODULE_FILE_MAX_BYTES` cap. Nearly every rule there decides a figure, so the only family with its own files
  // moves out: HOW the closing's database functions are written — the per-batch rebuild lock, a factory price
  // resolved once per (product, period), the exclude-codes array built once. They change how fast or how safely a
  // function runs, never what a figure means; every rule about what a number IS stays in `sales-closing`, which
  // KEEPS EVERY GLOB, so a closing migration loads the PAIR.
  {
    id: "sales-closing-sql",
    title: "Sales — how the closing's database functions are written",
    scope: "The shapes every sales and closing database function keeps: the advisory lock before a per-batch rollup rebuild deletes, phx_factory_price hoisted into one period_price CTE, and p_exclude_codes tested against an ARRAY() built once.",
    globs: [
      "src/lib/sales/customer-count-loader.ts",
      "supabase/migrations/*{closing,store_split,rollup,factory_price,exclude_codes,exec_customers,customer_sales}*",
      "tests/{sos-rollup-refresh-batch-lock,sales-reads-price-each-pair-once,closing-functions-price-once,sales-reads-exclude-codes-once}*",
    ],
    keywords: ["advisory lock", "rollup rebuild", "period_price", "phx_factory_price", "p_exclude_codes", "sublink"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-10-12, BY THE SAME HOOK-SHORTENING PASS AS `phoenix-crm-visits` ABOVE: splitting the two
  // longest sales-closing bullets at their clause boundaries took the module from 31 rules at 3,699 bytes to
  // 36 at 4,114, over the 4,000 pointer margin. The surfaces a closing is READ from are one family — the
  // premium workbook and the frozen old export, the Closing Matrix (No Office) tab, the Rankings tab and the
  // Performance Review pack — and NONE of them decides a number, which is why they are the safe half to move:
  // every money and golden rule stays in `sales-closing`, which keeps every glob it had, so an export file
  // loads the pair. Account: `docs/module-memory.md`, "Limits".
  {
    id: "sales-closing-exports",
    title: "Monthly Closing — the exports, the premium workbook and the Performance Review pack",
    scope: "The surfaces a closing is READ from rather than computed in: the premium executive workbook and the frozen old export, the Closing Matrix (No Office) tab, the Rankings tab, and the Performance Review pack — its series, its per-rep units-by-month block, its shared pipeline with the consolidated closing, and the total it is allowed to call national.",
    globs: [
      "src/lib/sales/{closing-consolidated-premium-export,closing-export-filename,closing-export-payload,closing-matrix-without-office,closing-performance-review,closing-performance-review-access,closing-performance-review-export,closing-performance-review-portal,closing-performance-review-regions,closing-performance-review-scope,closing-ranking-dress,closing-rep-ranking,closing-rep-ranking-export,closing-rep-ranking-filter,closing-rep-ranking-legacy-shape,closing-rep-ranking-line,closing-rep-ranking-workbook,closing-review-sheets,closing-workbook-lock,monthly-closing-consolidated-export,monthly-closing-export,rankings,rankings-page,sales-workbook-kit}.ts",
      "src/components/sales/{closing-matrix-table,closing-performance-review-workspace}.tsx",
      "src/components/sales/rankings/**",
      "tests/closing-{consolidated-export,engine-export,export-filename,export-matches-screen,export-organogram-region-labels,filtered-export-keeps-direct,matrix-no-office,performance-review,performance-review-export-gate,performance-review-series-reuse,total-sheet-matches-matrix,workbook-lock}*",
      "tests/closing-rep-ranking*",
      "tests/monthly-closing-export-*",
      "src/lib/sales/closing-film/**",
      "scripts/closing-film/**",
      "scripts/closing-film.ts",
    ],
    keywords: ["closing film", "closing export", "premium closing", "performance review", "rankings tab", "no office matrix", "consolidated closing", "national total", "filtered total", "workbook"],
    tables: [],
  },
  // 🔴 SPLIT 2026-11-14, FOR THE SAME REASON AND BY THE SAME TEST AS `sales-closing-exports` ABOVE: the
  // brick-tabs-per-District-Manager rule took `sales-closing` to a 4,131-byte pointer, over the 4,000
  // margin. Make It Happen — the forecast planner and its Excel and PDF — is its own family: it reads
  // the closing, never decides a closing number. `sales-closing` KEEPS EVERY GLOB IT HAD (make-it-happen
  // included), so a planner file loads the PAIR and every money rule still arrives.
  {
    id: "sales-make-it-happen",
    title: "Make It Happen — the forecast planner, its team list and its Excel and PDF",
    scope: "The Make It Happen forecast: who plans which rows, the per-person team list, the per-brick forecast, and the Excel and PDF files — the brick tabs per District Manager, then per medical rep.",
    globs: [
      "src/lib/sales/make-it-happen/**",
      "src/components/sales/make-it-happen/**",
      "app/**/make-it-happen/**",
      "tests/*make-it-happen*",
    ],
    keywords: ["make it happen", "forecast planner", "forecast per brick", "brick tab", "per dsm", "per mr"],
    tables: ["phx_make_it_happen"],
  },
  // 🔴 SPLIT 2026-12-04, FOR THE SAME REASON AND BY THE SAME TEST AS `sales-closing-exports` ABOVE: the
  // owner's one-month EPDA flat addition took `sales-closing` to a 4,035-byte pointer, over the 4,000
  // margin. The Business Review's pages, coverage notes and portal tallies are the half that decides no
  // number — they say how a figure is shown and which months it covers, never what it is. The golden rule
  // that the review reads the live engine stays in AGENTS.md §4, and `sales-closing` KEEPS EVERY GLOB IT
  // HAD (business-review included), so a review file loads the PAIR and every money rule still arrives.
  {
    id: "sales-business-review",
    title: "The Business Review — its pages, coverage notes and portal tallies",
    scope: "How the Business Review and its pack SHOW what the closing engine computes: the brick, customer and channel pages and the months they read, the coverage banner and its notes, the portal's district cards and earner tally against the header, and the names a review is headed by. What a number IS stays in `sales-closing`.",
    globs: [
      "src/lib/business-review/**",
      "src/components/business-review/**",
      "app/**/business-review/**",
      "src/lib/crm/company-visit-rows.ts",
      "supabase/migrations/*phx_crm_visit_rows*",
      "tests/*business-review*",
    ],
    keywords: ["business review", "review pack", "coverage banner", "district cards", "earners"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-15, FOR THE SAME REASON AND BY THE SAME TEST AS `sales-closing-exports` ABOVE:
  // the Kafr El-Sheikh 2 rule took `sales-closing` from 35 rules to 36 and its pointer from 3,960 to
  // 4,149, over the 4,000 margin. 🔴 THE MODULE WAS ALREADY AT THE MARGIN WITH 35 — 40 bytes under —
  // so no new rule of any length would have fitted, and shortening the incoming one could not have
  // helped: at 95 bytes of headline instead of 184 the pointer still read 4,060. That is what makes
  // this a split and not a trim.
  //
  // The half moved is the one that decides NO number: the Monthly Closing's screens and deep links,
  // and the detectors that REPORT on a closing without ever repairing one. Every money and golden
  // rule stays in `sales-closing`, which keeps every glob it had, so touching a screen or a drift
  // script loads the pair and a session cannot reach a detector without the rules it detects
  // against. Splitting the broad glob instead would silently drop a money rule from the sessions
  // that most need it — see the note above `sales-closing`. Account: `docs/module-memory.md`,
  // "Limits".
  {
    id: "sales-closing-screens",
    title: "Monthly Closing — the screens, the deep links and the drift detectors",
    scope: "The surfaces a closing is READ on and the checks that report on it, none of which decides a number: the matrix screen's head, filter and Details tab, the publish email's one link and the stale-deep-link notice, the publication-drift and Office-allocation-drift detectors, the nightly sales truth check and its declared differences, the month-completeness gate and the coverage banner, and the SoS dashboard cache. What a number IS stays in `sales-closing`.",
    globs: [
      "src/lib/sales/{closing-deep-link,closing-details-span,closing-filter-narrowing,closing-load-gate,closing-publication-drift,closing-publication-refresh,closing-publish-destination,office-allocation-drift,source-coverage,source-quiet-periods,sos-month-complete,sos-dashboard,portal-sos-dashboard}.ts",
      "src/components/sales/{closing-details-panel,closing-details-standalone,closing-matrix-table,monthly-closing-workspace}.tsx",
      "src/lib/reports/empty-seats.ts",
      "src/components/reports/empty-seats-board.tsx",
      "tests/vacancies-empty-seats*",
      "scripts/check-{closing-publication-drift,office-allocation-drift,sos-month-complete,sales-truth}.ts",
      "src/lib/sales/sales-truth-{declared,reconciliation,report}.ts",
      "src/lib/reconciliation/checks/sales-truth.ts",
      "tests/sales-truth-*",
      "tests/closing-{deep-link-silent-substitution,details-span-notice,load-gate,matrix-head-never-ellipsises,office-respread,publication-drift,publication-refresh,publish-email-destination,refresh-keeps-the-filter}*",
      "tests/{needs-you-board,sos-dashboard-packed-cache,sos-month-complete,source-coverage}*",
    ],
    keywords: ["closing screen", "closing matrix head", "closing details tab", "publication drift", "office allocation drift", "month completeness", "coverage banner", "deep link", "publish email link"],
    tables: [],
  },
  {
    id: "sales-imports",
    title: "Source of Sales — distributor imports, customer mapping and rollups",
    scope: "Getting sales INTO the system: the distributor uploads and their parsers, the normalizer, master data and the master map, customer/brick mapping and its guards, batch supersede, rollups, source coverage and the import diagnostics. What the closing then does with it is `sales-closing`.",
    globs: [
      "src/lib/sales/{normalizer,master-data,master-map,ai}/**",
      "src/lib/sales/{import,upload,source-of-sales,distributor,customer,mapping,sos}-*",
      "src/lib/sales/{sales-upload,sales-import-upload-path,monthly-distributor-import,monthly-import-request,parser,recognize,raw-template,bulk-import-gating,source-coverage,source-audit-workbook,master-workbook,offline-lookup-workbook,upload-validation}.ts",
      "app/**/{source-of-sales,master-data,customers-database}/**",
      "app/api/sales/{monthly-import,sales-upload}/**",
      "src/components/sales/{sales-upload,bulk-import,all-files-together}-workspace.tsx",
      "tests/*{source-of-sales,sos-,distributor,import,mapping,sales-upload}*",
      "supabase/migrations/*{source_of_sales,sos_,distributor}*",
    ],
    keywords: ["source of sales", "sos", "distributor", "distributors", "sales import", "sales upload", "master map", "customer map", "normalizer"],
    tables: ["source_of_sales", "sos_", "distributor"],
  },
  // 🔴 SPLIT 2026-11-14, FOR THE REASON `phoenix-crm-approvals` RECORDS: `sales-imports` measured a 4,106-byte
  // pointer against the 4,000 margin once the Master Map cold-build rule (the stall alert) landed. The Master
  // Map — the live Google Sheet's feed, its customer merge, its tree and the hourly plan cache — is its own
  // family with its own folders, so its two rules and its sheet note moved VERBATIM. `sales-imports` KEEPS
  // EVERY GLOB IT HAD, so a file under `src/lib/sales/master-map/` loads the PAIR and nothing that used to
  // arrive stops arriving. The customer-channel rule stays: `customer-channel.ts` is an import file too.
  {
    id: "sales-master-map",
    title: "Source of Sales — the Master Map sheet and its feed",
    scope: "The Master Map live Google Sheet: the feed it pulls, the customer merge into one row per shop, the region → area → brick tree, the hourly plan and its cache, and what a new server's first build costs the web thread.",
    globs: [
      "src/lib/sales/master-map/**",
      "app/api/sales/master-map/**",
      "tests/master-map-*",
    ],
    keywords: ["master map", "master map sheet", "find a pharmacy", "customer merge", "plan cache", "Code.gs"],
    tables: [],
  },
  // 🔴 SPLIT 2026-12-02, FOR THE SAME REASON: `sales-imports` measured a 4,131-byte pointer against the 4,000
  // margin once EPDA's one-sheet book (`EP-ALL`) landed. Which LAYOUT a distributor's sheet is read as — the
  // second EPDA templates, EGD's older layouts, several sheets in one Normalizer selection, the one-sheet EPDA
  // book — is its own family, so those four rules moved VERBATIM. `sales-imports` KEEPS EVERY GLOB IT HAD, so a
  // normalizer file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "sales-normalizer-templates",
    title: "Source of Sales — the Source Normalizer's distributor templates",
    scope: "Which layout a distributor's sheet is read as on the Source Normalizer: the template picker, a second template for one distributor, older layouts read as the same fields, several sheets in one selection, and a one-sheet book split across two distributors.",
    globs: [
      "src/lib/sales/normalizer/{branch-regions,distributor-templates,epda-combined,multi-file,profiles,detect-distributor,distributor-profile-store,header-normalize}.ts",
      "src/lib/sales/recognize.ts",
      "src/components/sales/normalizer-workspace.tsx",
      "tests/normalizer-*",
    ],
    keywords: ["normalizer template", "distributor template", "epda bulk 2", "epda pharmacies 2", "one sheet", "EP-ALL", "ramco branch"],
    tables: [],
  },
  // 🔴 SPLIT 2026-12-19 — the owner: "Split sales-imports" (its notes file measured 27,003 bytes, the fullest left,
  // against a 25k aim). Which customer a distributor's CODE names — the codes EPDA, EP-PHS and Ibn Sina reuse for
  // two pharmacies, the `-2` code splits and what erases them, the IS / IS-S twin copies, Office vs MC — is its own
  // family, so its fifteen notes moved VERBATIM; it has no rules yet. `sales-imports` KEEPS EVERY GLOB IT HAD.
  {
    id: "sales-distributor-codes",
    title: "Source of Sales — distributor client codes, shared codes and code splits",
    scope: "What a distributor's client or item code names: codes one distributor reuses for two pharmacies, the `-2` code splits and what erases them, a shared code's address, the IS / IS-S twin copies, EPDA's layouts and code changes, and which distributor a code like Office or MC is.",
    globs: [
      "src/lib/sales/{epda-owner-exception,import-epda-bonus-deduction}.ts",
      "tests/epda-*",
    ],
    keywords: ["shared code", "shared codes", "code split", "client code", "item code", "ep-phs", "epda pharmacies", "ibn sina", "is-s", "marcyrl"],
    tables: [],
  },
  {
    id: "sales-attribution",
    title: "Attribution, achievement, targets and sales territory",
    scope: "Who a sale is credited to and what it is measured against: the `au` attribution engine and its period-aware as-of resolution, achievement, monthly/rep targets, Sales vs Target, seat and area scope, bricks and the dated area moves.",
    globs: [
      "src/lib/sales/territory/**",
      "src/lib/sales/{attribution,brick,vs-target,rep,portal,targets}-*",
      "src/lib/sales/{monthly-attribution,monthly-targets,employee-achievement,seat-area-scope,medical-rep-area-scope,closing-area-merges,channels-by-rep,sfe-performance,vs-target,seat-tenure-credit}.ts",
      "src/lib/sales/dm-assessment/**",
      "src/components/sales/territory/**",
      "src/components/sales/dm-assessment/**",
      "app/**/{targets,territory-drilldown,brick-coverage,dm-assessment}/**",
      "tests/*{attribution,achievement,brick,upper-egypt,kafr-el-sheikh,delta,seat-tenure,dm-assessment}*",
      "tests/territory-*",
      "supabase/migrations/*{attribution,achievement,brick,monthly_targets}*",
    ],
    keywords: ["attribution", "achievement", "sales vs target", "monthly target", "monthly targets", "brick", "bricks", "line area map"],
    tables: ["au.", "line_area_map", "monthly_targets", "monthly_achievement"],
  },
  // 🔴 NOTES SPLIT 2026-12-19 (owner: "Split both notes", the recruitment and sales-attribution notes files,
  // sales-attribution at 25,105 bytes against a 25k aim): its 13 notes about the BRICK AND BLOCK MASTER — the
  // 668-brick reallocation, brick twins and decoys, a brick's area owned by its block, the four restamps a brick
  // move takes — moved here VERBATIM. No rule moved; `sales-attribution` keeps every glob.
  {
    id: "sales-bricks",
    title: "Sales — the brick and block master: reallocation, twins and area moves",
    scope: "The Source of Sales brick and block master itself: the 668-brick reallocation and the bricks it missed, duplicate brick ids and name twins, a brick's area owned by its block, the restamps a brick or block move needs, and hand-corrected brick pins.",
    globs: [
      "src/lib/sales/brick-suggestions.ts",
      "src/lib/sales/normalizer/brick-centroids.ts",
      "tests/brick-*",
    ],
    keywords: ["brick master", "block", "blocks", "reallocation", "brick twin", "brick move", "brick pin", "block split"],
    tables: [],
  },
  {
    id: "weekly-sales",
    title: "Weekly sales and stock",
    scope: "Weekly depot sales and stock uploads, the weekly BI and NSM/DSM exports, weekly mapping.",
    globs: [
      "src/lib/sales/weekly/**",
      "app/**/{weekly-sales,weekly-stock}/**",
      "tests/*weekly*",
      "supabase/migrations/*weekly*",
    ],
    keywords: ["weekly sales", "weekly stock", "weekly export", "weekly report", "nsm/dsm", "weekly bi"],
    tables: ["weekly_sales", "weekly_stock", "weekly_"],
  },
  {
    id: "direct-orders",
    title: "Direct orders",
    scope: "Direct orders from pharmacies, their pricing, the Finance booking month, the direct-order desk.",
    globs: [
      "src/lib/direct-orders/**",
      // The Marketing sheet ping obeys this module's one sheet-ping rule; `marketing`'s pointer had no room for a copy.
      "src/lib/marketing-requests/sheet-webhook.ts",
      "src/components/direct-orders/**",
      "app/**/{direct-orders,direct-orders-in-my-area}/**",
      "tests/*direct-order*",
      "supabase/migrations/*direct_order*",
    ],
    keywords: ["direct order", "direct orders", "direct-order"],
    tables: ["direct_order"],
  },
  // 🔴 SPLIT 2026-12-15, FOR THE REASON `phoenix-crm-approvals` RECORDS: the validated-once-everywhere rules took
  // `direct-orders` to a 4,204-byte pointer against the 4,000 margin. Whether an order's VENUE is proven is the clean
  // cut: its own files, its own hourly pass and its own table. `direct-orders` KEEPS EVERY GLOB IT HAD, so a venue
  // file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "direct-orders-venue-proof",
    title: "Direct orders — the venue validated from what Phoenix already holds",
    scope: "When a waiting direct-order venue is validated without a new capture: its customer validated in Phoenix CRM or Marketing, or its distributor code and a location on file. Also the location found from the distributor sheet's address, and how every screen words a decision Phoenix made by itself.",
    globs: [
      "src/lib/direct-orders/{venue-record-validation,pharmacy-validation,venue-validation-photos,field-evidence-gap}*",
      "src/lib/venues/{distributor-address-pin,pharmacy-location-on-file}*",
      "src/components/approvals-hub/direct-order-venue-validation-photos*",
      "tests/{direct-order-venue-on-record,direct-order-field-evidence-gap,validated-evidence-badge}*",
      "supabase/migrations/*address_pins*",
    ],
    keywords: ["validated once", "validated everywhere", "venue on record", "location on file", "sheet address", "distributor address", "address pin"],
    tables: ["distributor_address_pins"],
  },
  // 🔴 SPLIT 2026-12-20, FOR THE REASON `phoenix-crm-approvals` RECORDS: `direct-orders` measured a 3,890-byte
  // pointer with 27 rules against the 4,000 margin, so its next rule would have reddened the required job. Two
  // families with their own files move out, word for word: the CUSTOMER SEARCH (its SQL function, its migrations,
  // its tests and its speed account) and the LOOK of the module's screens (depth tokens, the flat invoice frames).
  // Every money, approval and month rule stays in `direct-orders`, which KEEPS EVERY GLOB IT HAD; each child also
  // claims the parent's files its rules are about (`service.ts` holds the search, the components draw the look),
  // so those files load the PAIR and nothing that used to arrive stops arriving.
  {
    id: "direct-orders-search",
    title: "Direct orders — the customer search",
    scope: "How a rep finds the pharmacy or customer for a direct order: phx_search_direct_order_customers, its short-probe key index, word-by-word name matching and its speed.",
    globs: [
      "src/lib/direct-orders/service.ts",
      "src/components/direct-orders/{distributor-customer-picker,pharmacy-combo-box}.tsx",
      "tests/{direct-order-search,direct-orders-arabic-search}*",
      "supabase/migrations/*direct_order*search*",
      "docs/direct-order-search-speed.md",
    ],
    keywords: ["customer search", "pharmacy search", "search keys", "short probe", "word by word", "direct order search", "direct-order search"],
    tables: ["phx_direct_order_search_keys", "phx_search_direct_order_customers"],
  },
  {
    id: "direct-orders-look",
    title: "Direct orders — the look of its screens",
    scope: "How the direct-order screens draw depth and their dark bands, and the invoice image frames that stay flat.",
    globs: [
      "src/components/direct-orders/**",
      "app/**/{direct-orders,direct-orders-in-my-area}/**",
      "tests/direct-orders-premium-depth*",
    ],
    keywords: ["direct order premium", "direct-order premium", "invoice image frame", "direct orders depth"],
    tables: [],
  },
  {
    id: "satoslim-orders",
    title: "Satoslim online orders",
    scope: "Satoslim's online orders from the agency's Easy Orders store: the two-minute sync, the dashboard, the returns sheet, the 08:30 email and the buyer's WhatsApp confirmation.",
    globs: [
      "src/lib/satoslim-orders/**",
      "src/components/admin/satoslim/**",
      "app/**/satoslim/**",
      "tests/satoslim-*",
      "supabase/migrations/*satoslim*",
    ],
    keywords: ["satoslim", "easy orders", "easy-orders", "address form", "reorder reminder"],
    tables: ["satoslim_"],
  },
  // 🔴 SPLIT 2026-11-27, FOR THE REASON `phoenix-crm-approvals` RECORDS: `direct-orders` measured a 4,012-byte
  // pointer against the 4,000 margin the moment the CEO-approves-an-order-without-a-receipt rule landed. The
  // DELIVERY-RECEIPT BOOKS are the clean cut: their own files, tables and desk, and their rules are read while
  // editing a receipt, not the approval chain or the booking month. `direct-orders` KEEPS EVERY GLOB IT HAD, so a
  // receipt file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "direct-order-receipts",
    title: "Direct orders — the delivery-receipt books",
    scope: "The printed receipt books: custody, entering a receipt on an order, the two originals, the warehouse exit and the due dates, the late manager's block, the verified print, the undo, an order standing without a receipt on the CEO's approval, and the paper books' documents.",
    globs: [
      "src/lib/direct-orders/{receipt-books,receipt-rules}.ts",
      "src/components/direct-orders/{direct-order-receipt-panel,receipt-books-desk,receipt-print-button}.tsx",
      "app/**/direct-orders/**/receipt*/**",
      "app/print/direct-order-receipt/**",
      "tests/direct-order-receipt-books*",
      "supabase/migrations/*direct_order*receipt*",
    ],
    keywords: ["receipt book", "receipt books", "delivery receipt", "without a receipt", "no receipt"],
    tables: ["direct_order_receipt", "direct_order_no_receipt"],
  },
  {
    id: "incentives",
    title: "Incentives and targets payout",
    scope: "The 2026 incentive scheme, achievement-to-payout, semester targets, the portal Incentive tab, the Super Admin's Incentives board.",
    globs: [
      "src/lib/incentives/**",
      "app/**/{incentive,incentives}/**",
      "src/components/sales/incentives/**",
      "tests/*incentive*",
    ],
    keywords: ["incentive", "incentives", "payout curve", "semester target"],
    tables: ["incentive"],
  },
  {
    id: "medical-insurance",
    title: "Medical Insurance (Libano-Suisse group policy, who is in and out, bill against plan)",
    scope: "The Libano-Suisse group medical policy: who should be on it, the insurer's member file for additions and deletions, what the year costs at the signed rate card, each bill against that plan, and the communication tools, forms, policy and emails behind it.",
    globs: [
      "src/lib/medical-insurance/**",
      "src/components/medical-insurance/**",
      "app/**/medical-insurance/**",
      "tests/medical-insurance*",
      "supabase/migrations/*medical_insurance*",
    ],
    keywords: ["medical insurance", "libano-suisse", "libano suisse", "insurance invoice", "additions and deletions", "member number"],
    tables: ["medical_insurance_"],
  },
  {
    id: "production-planning",
    title: "Production Planner (toll manufacturing — Ivyronc and Guamusin)",
    scope: "Run geometry and the buy list for two toll-manufactured products — a syrup measured in millilitres and a powder in 5 g sachets, twelve to a box — with stock per lot across three locations, the cost layer and its dollar rate, the consumption learner, and the two alarms: reorder and expiry.",
    globs: [
      "src/lib/production-planning/**",
      "src/components/production-planning/**",
      "app/**/production-planning/**",
      "app/api/cron/production-planning-*/**",
      "tests/production-planning-*",
      "supabase/migrations/*production_planning*",
    ],
    keywords: ["ivyronc", "guamusin", "sachet", "production planner", "production planning", "toll manufacturing", "egpi", "dbk", "raw material", "raw materials", "reorder alarm", "expiry alarm", "overage", "تشغيلة", "خامات", "جواموسين", "كيس"],
    tables: ["prodplan_"],
  },
  // 🔴 SPLIT 2026-12-19, FOR THE FILE, NOT THE POINTER: `.claude/rules/production-planning.md` measured
  // 65,330 bytes, over the ~40,000 characters at which Claude Code warns about one large memory file. The
  // sections for each product added after Ivyronc (Guamusin, Royanoxicam, Carvibradine, Saginkgo,
  // Royafloxacin) move out, in TWO modules, because their 47 rules made one 4,573-byte pointer against the
  // 4,000 margin `tests/module-memory.test.ts` holds: Guamusin and Royanoxicam here, the rest in
  // `production-planning-later-products`. Those rules decide numbers inside the ONE shared engine — there is
  // no file of the planner that belongs to a single product — so both modules carry EXACTLY the parent's
  // globs and tables: every file that loaded those rules before still loads them, now from files under the line.
  {
    id: "production-planning-products",
    title: "Production Planner — Guamusin and Royanoxicam",
    scope: "What the second and third products taught the planner: Guamusin's 5 g sachets, twelve to a box, and the four things it changed, then Royanoxicam 8 mg and the unit a tablet needed.",
    globs: [
      "src/lib/production-planning/**",
      "src/components/production-planning/**",
      "app/**/production-planning/**",
      "app/api/cron/production-planning-*/**",
      "tests/production-planning-*",
      "supabase/migrations/*production_planning*",
    ],
    keywords: ["guamusin", "royanoxicam", "جواموسين"],
    tables: ["prodplan_"],
  },
  {
    id: "production-planning-later-products",
    title: "Production Planner — Carvibradine, Saginkgo and Royafloxacin",
    scope: "What the later products taught the planner: Carvibradine's materials shared across factories, Saginkgo's capsule and the fourth measure unit, and Royafloxacin 500 mg on the Medizen store, at two factories with its stated weights and sample box, and in its review.",
    globs: [
      "src/lib/production-planning/**",
      "src/components/production-planning/**",
      "app/**/production-planning/**",
      "app/api/cron/production-planning-*/**",
      "tests/production-planning-*",
      "supabase/migrations/*production_planning*",
    ],
    keywords: ["carvibradine", "saginkgo", "royafloxacin", "medizen"],
    tables: ["prodplan_"],
  },
  // 🔴 SPLIT AGAIN 2026-12-19: `.claude/rules/production-planning.md` measured 35,052 bytes against the 40,000
  // `MODULE_FILE_MAX_BYTES` cap. The family with its own files moves out: the English/Arabic toggle and the
  // screen's measured fit and depth. Every rule that decides a quantity, a cost, a stock balance, access or who
  // is emailed stays in `production-planning`, which KEEPS EVERY GLOB IT HAD, so a file of this family loads the PAIR.
  {
    id: "production-planning-screen",
    title: "Production Planner — the language toggle and the screen's fit",
    scope: "The English or Arabic toggle and what it reaches (names, the stored plan title), how the planner's fit is measured in both shells, and the shared depth tokens its surfaces wear.",
    globs: [
      "src/lib/production-planning/strings.ts",
      "scripts/measure-production-planning-fit.mjs",
      "tests/production-planning-{strings,premium-depth,fits-the-screen,fit-fixture}*",
      "tests/fixtures/production-planning-fit.json",
    ],
    keywords: ["planner language toggle", "planner english arabic", "planner fit", "measure-production-planning-fit"],
    tables: [],
  },
  {
    id: "phoenix-crm",
    title: "Phoenix CRM (the reps' own CRM)",
    scope: "The rep's visit app on the web, plans and weeks, places and customers, list admission, approvals, location integrity, the CRM admin.",
    globs: [
      "src/lib/phoenix-crm/**",
      "src/components/phoenix-crm/**",
      "app/**/phoenix-crm/**",
      "tests/*phoenix-crm*",
      "supabase/migrations/*phoenix_crm*",
    ],
    keywords: ["phoenix crm", "phoenix-crm", "phoenix_crm", "visit app", "rep's app", "list admission", "location integrity", "mock location"],
    tables: ["phoenix_crm"],
  },
  // 🔴 SPLIT 2026-12-19, FOR THE FILE, NOT THE POINTER: `.claude/rules/phoenix-crm.md` measured 36,883 bytes
  // against the 40,000 `MODULE_FILE_MAX_BYTES` cap, and it is the module every Phoenix CRM file loads, so it
  // takes most new rules. Two families with their own files move out: the rep's first-visit notice, and the
  // one validation-review row with its admin refusal and the validate door's name fold and place cap. By the
  // rule that a split moves the SAFE half, everything that must guard EVERY Phoenix CRM file stays in
  // `phoenix-crm` — the golden rule and its exceptions, no email, only a live team is told, the paged read,
  // the test accounts, a name is display only — and `phoenix-crm` KEEPS EVERY GLOB IT HAD, so a file of
  // either family loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "phoenix-crm-first-visit-notice",
    title: "Phoenix CRM — the rep's first-visit notice",
    scope: "The notice that a rep submitted his first visit ever: who is told (every occupied manager seat above him and the SFE managers, never the rep), by which channels, once per rep, what counts as his own submission, and the customer's name isolated in the message.",
    globs: [
      "src/lib/phoenix-crm/server/{notifications,visits}.ts",
      "src/components/employee-portal/dashboards/crm-first-visit-board.tsx",
      "tests/phoenix-crm-first-visit*",
    ],
    keywords: ["first visit", "first-visit notice", "first visit ever"],
    tables: [],
  },
  {
    id: "phoenix-crm-validation-reviews",
    title: "Phoenix CRM — the validation review row, the admin refusal and the validate door",
    scope: "The one phoenix_crm_validation_reviews row a place has for all time and how a decision updates it, the AM-only Google check and the admin page's refuse and restore, the validate door's name fold and five-place cap, and the reviewer shown on the Decided tab.",
    globs: [
      "src/lib/phoenix-crm/google-place-rules.ts",
      "src/lib/phoenix-crm/server/{validation-reviews,list}.ts",
      "src/lib/phoenix-crm/server/validation-reviews/**",
      "src/components/phoenix-crm/validation-review-queue*.tsx",
      "app/**/validation-reviews/**",
      "supabase/migrations/*phoenix_crm_door_name_fold_and_place_cap*",
      "supabase/migrations/*phoenix_crm_insert_place*",
      "tests/phoenix-crm-{refuse-validation,google-place-check,validation-review-filters}*",
    ],
    keywords: ["validation review", "refuse a validation", "restore a validation", "google check", "five places", "validate door"],
    tables: ["phoenix_crm_validation_reviews"],
  },
  // 🔴 `phoenix-crm` KEEPS EVERY GLOB IT HAD, and `phoenix-crm-approvals` ADDS its own narrower ones,
  // so an approvals file loads the PAIR and nothing that used to arrive stops arriving. The split is
  // for the POINTER, not the file: phoenix-crm had 38 rules and its injected pointer measured 4,478
  // of the 4,500 bytes `tests/module-memory.test.ts` allows, so the NEXT CRM rule would have reddened
  // the required `validate` job (measured 2026-10-03: a real 39th rule took it to 4,518). The file
  // itself was only at 70% of its 72,000-byte cap — two different limits, and this was the small one.
  {
    id: "phoenix-crm-approvals",
    title: "Phoenix CRM — lists, validation, plans and approvals",
    scope: "Who may admit a customer to a rep's list and who validates it, grades, drop/add/bring-back, the weekly plan and its review, off-plan and pharmacy calls, and the decision queues that count what is waiting.",
    globs: [
      "src/lib/phoenix-crm/{adoption-rules,approval-nudge-rules,customer-list-grouping,entry-rules,list-request-rules,list-row-facts,list-sheet-hours,list-template-rules,monthly-plan-rules,offplan-day,pharmacy-call-rules,plan-board-answer,plan-edit-rules,plan-review-rules,plan-rules,unplanned-rules,validate-next}.ts",
      "src/lib/phoenix-crm/server/{adoption,approval-nudge,awaiting-decisions,decision-queues,refused-readings}.ts",
      "app/api/phoenix-crm/list/**",
      "app/**/phoenix-crm/list-template/**",
      "tests/phoenix-crm-{adoption,approval-notices,approval-nudge,customer-list-board,list-admission,list-curation,list-edges,list-row-facts,list-sheet-hours,list-template,manager-validates,refused-readings}*",
    ],
    keywords: ["list admission", "off-plan", "off plan", "bring back", "bring-back", "plan review", "decision queue", "awaiting decision", "validated at the door", "refused reading", "rough location", "drop from the list", "move the customer", "another rep", "curate"],
    tables: ["phoenix_crm_refused_readings", "phoenix_crm_customer_moves"],
  },
  // 🔴 SPLIT 2026-12-19, FOR THE FILE, NOT THE POINTER: `.claude/rules/phoenix-crm-approvals.md` measured
  // 35,396 bytes against the 40,000 `MODULE_FILE_MAX_BYTES` cap. Three rules with their own files leave: the
  // SFE's list sheet and its hours, the New hire accounts page (whose files this module's globs never
  // reached, so the rule now loads where its code is), and the refused capture, which joins
  // `phoenix-crm-refused-readings`. Every rule that decides what the door lets through, a cap, a count or a
  // step stays in `phoenix-crm-approvals` — the venue cap and rep exception pages included, because the
  // door reads what they write — and it KEEPS EVERY GLOB IT HAD.
  {
    id: "phoenix-crm-list-sheet",
    title: "Phoenix CRM — the SFE's list sheet: loading a whole list from a template",
    scope: "The list template SFE and the Super Admin download for one territory and upload filled: what a loaded customer carries and what he still needs at the door, the grade and potential in the sheet, and the sheet hours the loader reads.",
    globs: [
      "src/lib/phoenix-crm/{list-template-rules,list-sheet-hours}.ts",
      "src/lib/phoenix-crm/server/{list-template,list-template-workbook}.ts",
      "src/components/phoenix-crm/list-template-workspace.tsx",
      "app/**/phoenix-crm/list-template/**",
      "tests/phoenix-crm-{list-template,list-sheet-hours}*",
    ],
    keywords: ["list template", "list sheet", "load a list", "sheet hours"],
    tables: [],
  },
  {
    id: "phoenix-crm-new-hire-accounts",
    title: "Phoenix CRM — the New hire accounts page",
    scope: "The page the SFE Manager uses to send a new hire his account: who it can reach, which address it uses, and that it changes nobody's access.",
    globs: [
      "src/lib/new-hire-accounts/**",
      "src/components/new-hire-accounts/**",
      "app/**/new-hire-accounts/**",
      "tests/new-hire-accounts*",
      "tests/starter-logins*",
    ],
    keywords: ["new hire accounts", "new hire account", "send the account"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-10-20, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `phoenix-crm-approvals`
  // measured a 4,047-byte pointer against the 4,000 margin `tests/module-memory.test.ts` holds, the moment
  // the two-asks-a-week cap on editing a sent week taught its rule. The rep's weekly plan — the one week he
  // plans, its send, its review, the plan status words and asking to edit a sent week — is one family, so its
  // rules move together. `phoenix-crm-approvals` KEEPS EVERY GLOB IT HAD, so a plan file loads the PAIR and
  // nothing that used to arrive stops arriving.
  {
    id: "phoenix-crm-week-plan",
    title: "Phoenix CRM — the rep's weekly plan, its review and asking to edit it",
    scope: "The one week a rep plans and sends, the caps re-checked on the send, its review by the district manager, the words that say whose turn it is, the board that chases a sent week, and asking to edit a sent week — the district manager, then SFE, twice a week at most.",
    globs: [
      "src/lib/phoenix-crm/{monthly-plan-rules,plan-board-answer,plan-edit-rules,plan-review-rules,plan-rules,approval-nudge-rules,visit-tally}.ts",
      "src/lib/phoenix-crm/server/{plans,monthly-plans,plan-edits,plan-edit-expiry,plan-review,plan-day-status,approval-nudge,awaiting-decisions,decision-queues,visit-tally}.ts",
      "src/components/phoenix-crm/plan-*.tsx",
      "app/api/phoenix-crm/plans/{copy-source,decide,edit-requests,history,reviews,submit}/**",
      "tests/phoenix-crm-plan-*",
      "tests/phoenix-crm-visit-tally.test.ts",
    ],
    keywords: ["weekly plan", "ask to edit", "edit request", "plan edit", "send this week", "sent week", "plan status", "week to review", "visit tally", "last visit"],
    tables: ["phoenix_crm_plan"],
  },
  // 🔴 SPLIT AGAIN, 2026-10-04, FOR THE SAME REASON AS THE ONE ABOVE: `phoenix-crm` reached 33 rules and its
  // injected pointer measured 4,019 bytes against the 4,000 margin `tests/module-memory.test.ts` holds, the
  // moment the SFE's refused-readings board added its rule. The silent detectors (location, behaviour and
  // photo integrity) and the two SFE boards that read them are ONE family of rules — the
  // evidence a rep is never shown and who may read it — so they move together. `phoenix-crm` still keeps every
  // glob it had, so a file in this family loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "phoenix-crm-boards",
    title: "Phoenix CRM — the silent detectors and the SFE's boards",
    scope: "Location, behaviour and photo integrity, mock-location detection, refused readings and duplicate customers — the evidence a rep is never shown, and the admin boards that read it and who may open each.",
    globs: [
      "src/lib/phoenix-crm/{behaviour-integrity,duplicate-photos,location-integrity,refused-readings-rules}.ts",
      "src/lib/phoenix-crm/server/{behaviour,blind-payloads,duplicate-customers,integrity-board,location-integrity,photo-dupes,refused-readings-board,silent-detectors}.ts",
      // The location-integrity board's own pure modules and its view (2026-10-13). They sit under
      // `crm-integrity/`, which the `crm` module owns as a BROAD glob — so these narrow globs load
      // this file IN ADDITION to that one, which is the intended way round: the rules a session needs
      // when it touches the board are the detector rules, not the iReports360 analytics ones.
      "src/lib/crm-integrity/integrity-{board-filters,board-rows,case-map,case-story,settle-presets}.ts",
      "src/components/crm-integrity/integrity-{board-view,settle}.tsx",
      "app/**/phoenix-crm/{integrity,duplicates,refused-readings}/**",
      "app/api/cron/phoenix-crm-integrity-sweep/**",
      "tests/phoenix-crm-{behaviour-integrity,blind,duplicate,location-integrity,refused-readings-board}*",
      "tests/crm-integrity-*",
      // The Visit report generator (2026-10-15) reads the integrity evidence and shares its audience, so its
      // files load this module's rules too.
      "src/lib/phoenix-crm/{visit-report-*,server/visit-report*}.ts",
      "src/components/phoenix-crm/visit-report/**",
      "app/**/phoenix-crm/visit-report/**",
      "app/employee-portals/visit-report/**",
      "tests/phoenix-crm-visit-report*",
    ],
    keywords: ["visit report", "integrity board", "behaviour integrity", "photo sweep", "duplicate customers", "refused readings", "mock-location", "mock location detection"],
    tables: ["phoenix_crm_location_integrity", "phoenix_crm_behaviour_integrity", "phoenix_crm_photo_fingerprints"],
  },
  // 🔴 SPLIT 2026-12-19, FOR THE FILE, NOT THE POINTER: `.claude/rules/phoenix-crm-boards.md` measured 35,848
  // bytes against the 40,000 `MODULE_FILE_MAX_BYTES` cap. The Location integrity board's SCREEN moves out — how a
  // case reads (one headline, the story on opening it), the filters, and the one mapping the screen and its
  // export share — because its files are its own and none of its rules decides what a detector files, what is
  // strong, who settles or who reads. Every detector, settlement and audience rule stays in
  // `phoenix-crm-boards`, which KEEPS EVERY GLOB IT HAD, so a screen file loads the PAIR.
  {
    id: "phoenix-crm-integrity-board-screen",
    title: "Phoenix CRM — the Location integrity board's screen: the case story, the filters, the export",
    scope: "How the Location integrity board is read and judged from: one headline per case with the story and evidence on opening it, the sixteen filter groups in the address, the one row mapping and matcher the screen and its export share, and the case panel's prose.",
    globs: [
      "src/lib/crm-integrity/integrity-{board-filters,board-rows,case-map,case-story}.ts",
      "src/components/crm-integrity/integrity-board-view.tsx",
      "app/**/phoenix-crm/integrity/**",
      "tests/crm-integrity-board-view*",
    ],
    keywords: ["integrity board filters", "integrity export", "case panel", "case story"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-20, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `phoenix-crm-boards`'s
  // injected pointer measured 4,098 bytes against the 4,000-byte margin the moment the Visit Report's
  // manager choice landed (owner, 2026-10-20: "when you filter by manager you find no manager"). The
  // Visit Report generator is the clean cut: its audience, its fields by reader tier, its manager and
  // district kinds and its own-visit rows are read while editing the generator, never while editing a
  // silent detector. `phoenix-crm-boards` KEEPS EVERY GLOB IT HAD, so a visit-report file loads the PAIR.
  {
    id: "phoenix-crm-visit-report",
    title: "Phoenix CRM — the Visit Report generator",
    scope: "The Visit Report: who may run it and for whom (a rep, a district or a manager), the fields each reader tier may see, the participants filter, and a manager's own visits listed but counted nowhere.",
    globs: [
      "src/lib/phoenix-crm/{visit-report-*,server/visit-report*}.ts",
      "src/components/phoenix-crm/visit-report/**",
      "app/**/phoenix-crm/visit-report/**",
      "app/employee-portals/visit-report/**",
      "tests/phoenix-crm-visit-report*",
    ],
    keywords: ["visit report", "who visited", "visit report generator", "manager's own visit"],
    tables: [],
  },
  // 🔴 SPLIT AGAIN, 2026-10-13, ONE BYTE OVER: `phoenix-crm-boards` reached 33 rules and its injected
  // pointer measured 4,001 bytes against the 4,000-byte margin, the moment a browser-blocked
  // permission added its two rules. The refusals a capture leaves behind are one family — the table,
  // its four reasons, the SFE's board that reads them and the browser's own report of a blocked
  // permission — so they move together. `phoenix-crm-boards` and `phoenix-crm-approvals` keep every
  // glob they had, so a file here loads this file IN ADDITION to theirs and nothing stops arriving.
  {
    id: "phoenix-crm-refused-readings",
    title: "Phoenix CRM — the refusals a capture leaves behind",
    scope: "Every capture Phoenix CRM did not keep: the three server refusals (no fix, too rough, off its Google listing), the browser's own report that it blocked location or the camera, and the one board the SFE and the Super Admin read them on. Since 10 Nov 2026 also the four far-visit safeguards: the impossible-location refusal, the stuck-rep alert, the far visit kept as a refused attempt (refused by default, nobody approves one since 9 Dec 2026), and the 500 m line of an account. Since 25 Dec 2026 also the refusal of a fake location, told in three steps (HR, then the direct manager, then the NSM) and shown on Suspicious; since 26 Dec 2026 the phone each visit came from, his answer about it there too, and the fingerprint or face that opens Phoenix CRM on one phone a rep.",
    globs: [
      "src/lib/phoenix-crm/refused-readings-rules.ts",
      "src/lib/phoenix-crm/server/refused-readings.ts",
      "src/lib/phoenix-crm/server/refused-readings-board.ts",
      "src/components/phoenix-crm/report-blocked-permission.ts",
      "src/components/admin/refused-try-map.tsx",
      "app/**/phoenix-crm/refused-readings/**",
      "app/api/phoenix-crm/refused-readings/**",
      "tests/phoenix-crm-refused-readings*",
      "src/lib/phoenix-crm/{fake-location-rules,fake-location-notice,reading-marks}.ts",
      "src/lib/phoenix-crm/suspicious-paths.ts",
      "src/lib/phoenix-crm/server/{fake-location,fake-location-attempts,fake-location-words,suspicious-visits}.ts",
      "src/components/admin/suspicious-visits-view.tsx",
      "app/**/suspicious/**",
      "supabase/migrations/*phoenix_crm_fake_location_attempts*",
      "src/components/phoenix-crm/location-reader.ts",
      "src/lib/phoenix-crm/visit-phone-rules.ts",
      "src/lib/phoenix-crm/server/visit-phones.ts",
      "src/components/admin/account-phone*.tsx",
      "app/api/admin/phoenix-crm/account-phones/**",
      "scripts/phoenix-crm-register-phones.ts",
      "supabase/migrations/*phoenix_crm_visit_phones*",
      "tests/phoenix-crm-visit-phones*",
      "src/lib/phoenix-crm/lock-rules.ts",
      "src/lib/phoenix-crm/server/crm-lock*.ts",
      "src/lib/auth/webauthn-crm-lock.ts",
      "src/components/phoenix-crm/crm-lock*.tsx",
      "app/api/phoenix-crm/lock/**",
      "app/api/admin/phoenix-crm/lock-exemption/**",
      "scripts/phoenix-crm-lock.ts",
      "supabase/migrations/*phoenix_crm_lock*",
      "tests/phoenix-crm-lock*",
      "supabase/migrations/*phoenix_crm_refused_fake_location*",
      "tests/phoenix-crm-fake-location*",
      "src/lib/phoenix-crm/far-visit-safeguards.ts",
      "src/lib/phoenix-crm/server/far-visit-safeguards.ts",
      "app/**/phoenix-crm/far-visit-holds/**",
      "supabase/migrations/*phoenix_crm_far_visit_safeguards*",
      "tests/phoenix-crm-far-visit-safeguards*",
      "src/lib/phoenix-crm/far-visit-week-rules.ts",
      "src/lib/phoenix-crm/server/far-visit-week-*.ts",
      "src/components/phoenix-crm/far-visit-week-report-view.tsx",
      "app/**/far-visit-week/**",
      "app/api/phoenix-crm/far-visit-week-report/**",
      "tests/phoenix-crm-far-visit-week*",
      "src/lib/phoenix-crm/places-to-recheck-rules.ts",
      "src/lib/phoenix-crm/server/places-to-recheck.ts",
      "src/components/admin/place-recheck-actions.tsx",
      "src/lib/reconciliation/checks/phoenix-crm-places.ts",
      "supabase/migrations/*phoenix_crm_validation_gap_fixes*",
      "supabase/migrations/*phoenix_crm_bring_back_never_validates_without_place*",
      "scripts/phoenix-crm-refile-no-brick-places.ts",
      "scripts/phoenix-crm-validation-repair-plan.ts",
    ],
    keywords: ["refused reading", "refused readings", "blocked permission", "location blocked", "camera blocked", "off listing", "off_listing", "rough location", "impossible travel", "impossible location", "stuck rep", "far-visit hold", "held for SFE", "far visits held", "refused attempt", "far-visit week"],
    tables: ["phoenix_crm_refused_readings", "phoenix_crm_far_visit_holds"],
  },
  // Owner, 26 Dec 2026. It belongs to two request modules and to approvals, and none of the three would load it for the others.
  {
    id: "fake-location-holds",
    title: "Requests on hold for a fake location",
    scope: "The marketing requests and direct orders the administrator holds because a rep used a fake location on their customer: what holds one, who is told why, Release and Cancel, and every queue that leaves a held one out.",
    globs: [
      "src/lib/approvals/fake-location-hold*.ts",
      "src/lib/finance/requests-on-hold.ts",
      "src/components/approvals-hub/fake-location-hold-band.tsx",
      "app/**/approvals/on-hold/**",
      "supabase/migrations/*fake_location_request_holds*",
      "tests/fake-location-holds*",
    ],
    keywords: ["fake location hold", "request on hold", "requests on hold", "on hold page", "held for a fake location"],
    tables: ["fake_location_request_holds"],
  },
  // 🔴 SPLIT, 2026-10-26: the signed-out 401 rule took `phoenix-crm`'s pointer to 4,031, over the 4,000
  // margin. What a Phoenix CRM request hands the screen is one family — the value it returns, the sentence a
  // refusal reads as, the Try again a dropped connection leaves, the 401 an ended sign-in answers — and none of
  // it decides who may do what, so it is the safe half to move. `phoenix-crm` keeps every glob it had, so a
  // file here loads the pair. Account: `docs/module-memory.md`, "Limits".
  {
    id: "phoenix-crm-requests",
    title: "Phoenix CRM — how a request answers the screen",
    scope: "What a Phoenix CRM read or save hands back to the screen: the value useCrmGet and crmPost return, the browser's own refusals and how they are named, the Try again a dropped connection leaves and a refusal never does, and the 401 an ended sign-in answers.",
    globs: [
      "src/components/phoenix-crm/api.ts",
      "src/components/phoenix-crm/first-read.ts",
      "src/lib/phoenix-crm/first-read.ts",
      "src/lib/phoenix-crm/server/first-read.ts",
      "src/lib/phoenix-crm/server/page.ts",
      "src/lib/phoenix-crm/server/overview.ts",
      "src/lib/phoenix-crm/server/http.ts",
      "src/lib/auth/signed-out-refusal.ts",
      "tests/phoenix-crm-signed-out*",
      "tests/phoenix-crm-tap-to-retry*",
      "tests/phoenix-crm-plan-read-limit*",
      "tests/phoenix-crm-browser-name*",
      "tests/phoenix-crm-shared-place.test.ts",
      "tests/phoenix-crm-first-read*",
      "src/components/layout/{announced-link,route-transition-provider}.tsx",
      "src/lib/navigation/{route-in-flight,route-stall}.ts",
      "src/lib/utils/shared-build.ts",
      "src/components/phoenix-crm/reload-run.ts",
      "app/employee-portals/field-crm/page.tsx",
      "tests/repeated-request-burst*",
      "src/lib/phoenix-crm/instant-open*.ts",
      "src/components/phoenix-crm/instant-open-{client,visits}.{ts,tsx}",
      "public/phoenix-visits-sw.js",
      "tests/instant-open-visits.test.ts",
    ],
    keywords: ["first read", "same request", "burst of requests", "database freeze", "tap to retry", "try again", "signed out", "signed_out", "session ended", "connection dropped", "load failed", "failed to fetch", "useCrmGet", "crmPost", "useCrmAction", "browserNamed", "phoenixCrmFailure"],
    tables: [],
  },
  // 🔴 NEW 2026-10-17, its own module from birth: the district manager's weekly plan is a separate table
  // family with its own approval chain, its own visits that count in HIS report only, and Manager's own
  // list. Its rules are the owner's five rounds of 2026-10-16, and none of them binds a rep's plan, so they
  // must not grow `phoenix-crm`'s pointer. `phoenix-crm` keeps every glob it had, so a file here loads the
  // pair and nothing that used to arrive stops arriving.
  {
    id: "phoenix-crm-manager-plan",
    title: "Phoenix CRM — the district manager's weekly plan",
    scope: "The district manager's own week in Phoenix CRM: with a rep, Admin or a single visit per half-day, Manager's own list, his single visits, the RSM/NSM approval in the Approvals Hub, the actual-versus-planned report, and the switch that retires his legacy Weekly Plan.",
    globs: [
      "src/lib/phoenix-crm/manager-plan-rules.ts",
      "src/lib/phoenix-crm/manager-visit-*.ts",
      "src/lib/phoenix-crm/server/manager-*.ts",
      "src/components/phoenix-crm/manager-*.tsx",
      "src/components/approvals-hub/manager-plan-*.tsx",
      "src/lib/workforce/plan-second-approver.ts",
      "app/api/phoenix-crm/manager-plans/**",
      "src/lib/phoenix-crm/old-crm-plan-*.ts",
      "src/lib/phoenix-crm/server/manager-old-crm-weeks.ts",
      "supabase/migrations/*phoenix_crm_manager_plan*",
      "tests/phoenix-crm-manager-plan*",
      "tests/phoenix-crm-training-manager-plan*",
    ],
    keywords: ["manager plan", "manager's plan", "manager's own list", "district manager plan", "district manager's plan", "dm plan", "single visits"],
    tables: ["phoenix_crm_manager_"],
  },
  // 🔴 SPLIT, 2026-10-23, BEFORE `phoenix-crm-manager-plan` CROSSED THE POINTER MARGIN: its 34th rule — the marks
  // on each customer of his plan board — measured its injected pointer at 4,089 bytes against the 4,000 margin
  // `tests/module-memory.test.ts` holds. The marks are their own read and their own rules; the board and the
  // server file still match `phoenix-crm-manager-plan`'s globs, so a file here loads the pair.
  {
    id: "phoenix-crm-manager-customer-marks",
    title: "Phoenix CRM — the marks on each customer of a manager's plan board",
    scope: "What a manager sees on each customer while he plans his week: the grade edge, the rep's visits this month against the grade's number, his own visits, a live marketing request, the groups the shown customers share, and Go first.",
    globs: [
      "src/lib/phoenix-crm/manager-customer-marks-rules.ts",
      "src/lib/phoenix-crm/server/manager-customer-marks.ts",
      "src/components/phoenix-crm/manager-customer-marks.tsx",
      "app/api/phoenix-crm/manager-plans/customers/insight/**",
      "tests/phoenix-crm-manager-customer-marks*",
      "src/lib/phoenix-crm/visit-times-rules.ts",
      "src/lib/phoenix-crm/server/manager-visit-times.ts",
      "src/components/phoenix-crm/visit-times.tsx",
      "app/api/phoenix-crm/manager-plans/customers/visit-times/**",
      "tests/phoenix-crm-visit-times*",
    ],
    keywords: ["customer marks", "go first", "frequency pips", "highlight the customers", "marketing request on the customer", "show visit times", "last visit time"],
    tables: [],
  },
  // The Focus list (owner, 2026-11-28): a rep or his district manager puts a PM customer in focus with a written
  // reason; the manager keeps or returns it and reads how often each was visited, when and where last.
  {
    id: "phoenix-crm-focus-list",
    title: "Phoenix CRM — the Focus list",
    scope: "The PM customers a rep or his manager put in focus with a written reason, grouped by grade then brick; the manager's keep or return, and his tracking of how often, when and where each was visited in a From–To period.",
    globs: [
      "src/lib/phoenix-crm/focus-list-rules.ts",
      "src/lib/phoenix-crm/server/focus-list.ts",
      "src/components/phoenix-crm/focus-list-tab.tsx",
      "app/api/phoenix-crm/focus/**",
      "tests/phoenix-crm-focus-list*",
      "supabase/migrations/*phoenix_crm_focus_list*",
    ],
    keywords: ["focus list", "push to focus", "focus customer", "focus tracking", "keep or return"],
    tables: ["phoenix_crm_focus_customers"],
  },
  // 🔴 SPLIT, 2026-10-23, WHEN `phoenix-crm-manager-plan` CROSSED THE POINTER MARGIN AGAIN: its 35th rule — a district
  // manager's half-day with his manager or product manager — measured its injected pointer at 4,038 bytes against
  // the 4,000 margin `tests/module-memory.test.ts` holds. The two half-days spent with another manager (`with_dm`,
  // `with_senior`) are one family and move together; every glob here is also `phoenix-crm-manager-plan`'s, so a
  // file here loads the pair and nothing that used to arrive stops arriving.
  {
    id: "phoenix-crm-manager-ride-alongs",
    title: "Phoenix CRM — a manager's half-day with another manager",
    scope: "The half-days a manager spends with another manager rather than a rep: a regional, national or product manager's With a district manager (`with_dm`), and the double visit between two of a line's managers (`with_senior`: the DM's With my manager or product manager, everyone else's With a manager or product manager), its organogram picker, the areas ticked, Done by a chain visit, and how the Approvals Hub shows them.",
    globs: [
      "src/lib/phoenix-crm/manager-plan-rules.ts",
      "src/lib/phoenix-crm/server/manager-plans.ts",
      "src/lib/phoenix-crm/server/manager-plan-report.ts",
      "src/components/phoenix-crm/manager-plan-board.tsx",
      "src/components/approvals-hub/manager-plan-request-detail.tsx",
      "src/lib/phoenix-crm/manager-day-plan.ts",
      "src/lib/phoenix-crm/manager-visit-detail.ts",
      "src/lib/phoenix-crm/server/manager-visit-details.ts",
      // The day table that shows those visits against the plan (owner, 2026-10-28): `phoenix-crm-manager-plan` sat at
      // 3,990 of its 4,000-byte pointer margin, so its said-once rule lives here, beside `manager-day-plan.ts`.
      "src/lib/phoenix-crm/manager-visit-table.ts",
      "src/components/phoenix-crm/manager-plan-actual-table.tsx",
      "src/lib/phoenix-crm/server/manager-customers.ts",
      "supabase/migrations/*phoenix_crm_manager_plan_with_*",
      "tests/phoenix-crm-manager-plan*",
    ],
    keywords: ["with a district manager", "with my manager", "visit with dm", "with the regional manager", "with the product manager", "ride-along half-day"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-11-01, WHEN `phoenix-crm-manager-plan` CROSSED THE POINTER MARGIN A FOURTH TIME: the conversation on
  // a manager's week measured its injected pointer at 4,159 bytes against the 4,000 margin
  // `tests/module-memory.test.ts` holds. The thread is its own read, route and notice; the board and the hub page still
  // match `phoenix-crm-manager-plan`'s globs, so a file here loads the pair.
  {
    id: "phoenix-crm-manager-plan-conversation",
    title: "Phoenix CRM — the conversation on a manager's week",
    scope: "The thread on a manager's weekly plan: open from its first send, shown behind a button on his board and under the decision in the Approvals Hub, read and written by whoever opens that week, and told to the people on its approval in-app, by Telegram and on the phone, never by email.",
    globs: [
      "src/lib/phoenix-crm/server/manager-plan-conversation.ts",
      "app/api/phoenix-crm/manager-plans/conversation/**",
      "src/components/phoenix-crm/manager-plan-board.tsx",
      "src/components/approvals-hub/manager-plan-request-detail.tsx",
      "supabase/migrations/*record_conversation_manager_plans*",
    ],
    keywords: ["conversation on the weekly plan", "manager plan conversation", "weekly plan conversation", "conversation on a manager's week"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-10-24, WHEN `phoenix-crm-manager-plan` CROSSED THE POINTER MARGIN A THIRD TIME: the Training
  // Manager's week (three rules at once) measured its injected pointer at 4,238 bytes against the 4,000 margin
  // `tests/module-memory.test.ts` holds. Her kind, her region scopes and her companion visits are one family and
  // move together; every glob here is also `phoenix-crm-manager-plan`'s, so a file here loads the pair and nothing
  // that used to arrive stops arriving.
  {
    id: "phoenix-crm-manager-plan-training-manager",
    title: "Phoenix CRM — the Training Manager's weekly plan",
    scope: "The Training Manager's own week in Phoenix CRM: her plan kind with no seat, a region then a rep, an area or the Office per half-day, never a doctor, and her place as the companion on a rep's visit on every line.",
    globs: [
      "src/lib/phoenix-crm/manager-plan-rules.ts",
      "src/lib/phoenix-crm/server/manager-plan-reach.ts",
      "src/lib/phoenix-crm/server/manager-plans.ts",
      "src/components/phoenix-crm/manager-plan-board.tsx",
      "supabase/migrations/*phoenix_crm_manager_plan_training_manager*",
      "tests/phoenix-crm-manager-plan*",
      "tests/phoenix-crm-training-manager-plan*",
    ],
    keywords: ["training manager plan", "training manager's plan", "training manager week", "with an area", "region scope"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-12-09, WHEN `phoenix-crm-manager-plan` CROSSED THE POINTER MARGIN AGAIN (4,159 bytes against the
  // 4,000 margin) with the district manager's admin work limits. The cap reader and its test are their own files; the
  // rules, the save and the board still match `phoenix-crm-manager-plan`'s globs, so a file here loads the pair.
  {
    id: "phoenix-crm-manager-plan-admin-work",
    title: "Phoenix CRM — a district manager's admin work days",
    scope: "A district manager's Admin work days on his weekly plan: one a week and two a calendar month at most, each with a written paragraph of what he will do, checked at the half-day save and again at the send.",
    globs: [
      "src/lib/phoenix-crm/manager-plan-rules.ts",
      "src/lib/phoenix-crm/server/manager-admin-work-cap.ts",
      "src/lib/phoenix-crm/server/manager-plans.ts",
      "src/components/phoenix-crm/manager-plan-board.tsx",
      "tests/phoenix-crm-manager-admin-work*",
    ],
    keywords: ["admin work day", "admin work days", "admin day", "admin work paragraph", "admin work limit"],
    tables: [],
  },
  // 🔴 SPLIT AT BIRTH, 2026-12-13: Managers' plans — the sales, product and training managers' approved weeks side by side and the Conflict
  // Request (A-9's "Plan alignment") — kept out of `phoenix-crm-manager-plan`, whose pointer sits at its margin.
  // Its server file and screen still match that module's globs, so a file here loads the pair.
  {
    id: "phoenix-crm-manager-plan-sharing",
    title: "Phoenix CRM — Managers' plans and the Conflict Request",
    scope: "The regional and national sales managers, the product managers and the Training Manager see one another's approved weeks, read by the CEO, the Marketing Manager and the Super Admin; one sends another a Conflict Request about the same person on the same day, and the sales manager's plan comes first.",
    globs: [
      "src/lib/phoenix-crm/manager-plan-sharing-rules.ts",
      "src/lib/phoenix-crm/server/manager-plan-sharing.ts",
      "src/components/phoenix-crm/manager-shared-plans.tsx",
      "app/employee-portals/plans/managers/**",
      "app/api/phoenix-crm/manager-plans/shared/**",
      "app/api/phoenix-crm/manager-plans/conflicts/**",
      "supabase/migrations/*phoenix_crm_manager_plan_conflicts*",
      "tests/phoenix-crm-manager-plan-sharing*",
    ],
    keywords: ["managers' plans", "managers plans", "conflict request", "plan alignment", "other managers' plans", "shared plans"],
    tables: ["phoenix_crm_manager_plan_conflicts"],
  },
  // 🔴 SPLIT, 2026-11-09, WHEN `phoenix-crm-manager-plan` CROSSED THE POINTER MARGIN A FOURTH TIME: the week at a
  // glance and its Excel file (the premium pass of Plan your week in Phoenix CRM) measured the injected pointer at
  // 4,076 bytes against the 4,000 margin. The glance is its own pure module, panel, workbook and route; the board
  // still matches `phoenix-crm-manager-plan`'s globs, so a file here loads the pair.
  {
    id: "phoenix-crm-manager-week-glance",
    title: "Phoenix CRM — a manager's week at a glance and its Excel file",
    scope: "The week at a glance above a manager's plan board — half-days planned and still to plan, the kind bar, the week grid, the districts, people and customers of the week — the district manager's day pill, and the week downloaded as Excel through the board's own door.",
    globs: [
      "src/lib/phoenix-crm/manager-week-glance.ts",
      "src/components/phoenix-crm/manager-week-glance.tsx",
      "src/components/approvals-hub/manager-plan-request-detail.tsx",
      "src/lib/phoenix-crm/server/manager-week-workbook.ts",
      "app/api/phoenix-crm/manager-plans/export/**",
      "src/components/phoenix-crm/manager-plan-board.tsx",
      "tests/phoenix-crm-manager-week-glance*",
    ],
    keywords: ["week at a glance", "plan your week", "manager week export", "district manager day pill"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-10-08, BEFORE `phoenix-crm` OR `phoenix-crm-boards` COULD CROSS THE POINTER MARGIN: the
  // photo-validation audit taught seven rules at once (the signboard check, the closed refusal reasons, the
  // "Validate again" notice, the validate-first order, the Place checks reader, the same-seat merge and the
  // brick lookup). They are one family — what makes a captured place a VALIDATED one, and what the rep is
  // told when it is not — so they move together. `phoenix-crm` keeps every glob it had, so a file here loads
  // the pair and nothing that used to arrive stops arriving.
  {
    id: "phoenix-crm-validation",
    title: "Phoenix CRM — validating a place: the signboard, the refusal, the merge",
    scope: "What turns a captured place into a validated one — the signboard read, capture trust, the shared place a rep captures once and seats customers in, the timetable read, the Place checks page, the closed refusal reasons the rep is told, the customers waiting to be captured again, the validate-first order, the brick lookup and the same-seat duplicate merge.",
    globs: [
      "src/lib/phoenix-crm/{signboard-rules,sign-timetable,sign-timings-rules,schedule-rules,shared-place-rules,shared-place-groups,place-match-groups,validation-feedback,duplicate-merge-rules,validation-review-filters,place-photo-size,photo-reading-rules,pm-name-rules,trusted-point-rules,line-twins,line-lookalikes}.ts",
      "src/lib/phoenix-crm/server/{venue-timetable,sign-timings,signboard-check,signboard-sweep,signboard-holds,schedule-check,shared-places,place-location,place-match-groups,validation-reviews,full-name-reviews,trusted-point,line-twins,line-lookalikes}.ts",
      // The reviews' parts since the split of 23 Nov 2026: `validation-reviews.ts` re-exports them.
      "src/lib/phoenix-crm/server/validation-reviews/**",
      "src/components/phoenix-crm/{seat-in-venue-screen,venue-timetable-screen,refusal-reason-field,reopened-customer-list,shared-place-customers,shared-place-list,shared-place-screens,place-match-board,validated-place-list,validation-review-queue,validation-reviews-board,signboard-retake-screen,live-photo-capture,capture-location,full-name-checks,pm-name-fields,trusted-point-screen,line-lookalike-board}.tsx",
      // The four lists' own parts since the split of 23 Nov 2026 (what is read, and the decision).
      "src/components/phoenix-crm/{shared-place-customers,shared-place-list,validated-place-list,validation-review-queue}-{evidence,decision}.tsx",
      // The camera's own reading (2026-10-22): which of its readings becomes the photo's is what capture
      // trust later measures, so a session editing the camera gets the cold-reading rule with it.
      "src/components/phoenix-crm/location-receiver.ts",
      // The Phoenix Camera seal (2026-11-20): what makes an offline sealed photo stand in for the live reading.
      "src/lib/phoenix-crm/field-camera/**",
      "src/lib/phoenix-crm/server/field-camera{,-seal,-sync}.ts",
      // The camera's items and the Super Admin's Camera reviews page (2026-11-20): record at once or keep for him.
      "src/lib/phoenix-crm/{camera-item-rules.ts,server/camera-items.ts}",
      "src/components/phoenix-crm/camera-reviews-board.tsx",
      "app/**/field-crm/camera-reviews/**",
      "app/api/phoenix-crm/{field-camera,camera-reviews}/**",
      "scripts/phoenix-camera-publish-release.ts",
      "scripts/field-camera/**",
      "app/**/field-crm/validation-reviews/**",
      "app/api/phoenix-crm/{shared-places,validation-reviews,full-names}/**",
      "app/api/phoenix-crm/list/places/{seat,signboard,trusted-point}/**",
      "scripts/{phoenix-crm-merge-same-seat-duplicates.ts,phoenix-crm-reread-signboards.mjs,phoenix-crm-trusted-point.ts,phoenix-crm-line-twins.ts}",
      "tests/phoenix-crm-{seat-in-venue,sign-days,sign-timetable,signboard-check,held-signboard,capture-trust-place,validation-feedback,place-brick-lookup,place-location-frozen,place-match-groups,shared-place,duplicate-merge,refuse-validation,validation-review-filters,place-checks-in-overflow,photo-reading,doctor-full-name,trusted-point,line-twins,line-lookalikes,field-camera-seal,camera-items}*",
    ],
    keywords: ["signboard", "refusal reason", "validate again", "duplicate merge", "place checks", "capture trust", "brick lookup", "shared place", "polyclinic", "timetable", "same place", "place match", "full name", "doctor name"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-10-17, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `phoenix-crm-validation`
  // measured a 4,160-byte pointer against the 4,000 margin `tests/module-memory.test.ts` holds, the moment
  // the same-place comparison taught its rule. What the Place checks PAGE draws and how the Super Admin
  // decides on it — the polyclinic groups, the bulk answers, the rejections taken back, the comments and
  // the same-place comparison — is one family, so it moves together. `phoenix-crm-validation` KEEPS EVERY
  // GLOB IT HAD, so a Place checks file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "phoenix-crm-place-checks",
    title: "Phoenix CRM — the Place checks page: groups, the same-place comparison and the decisions",
    scope: "What the Place checks page draws and how the Super Admin decides on it and the SFE Manager recommends — the polyclinics tab and its groups, the same-place comparison between reps, the bulk answers, a rejection taken back, the comments and a district manager's read-only board.",
    globs: [
      "src/lib/phoenix-crm/{shared-place-groups,place-match-groups,customer-match-groups,validation-review-filters,place-checks-on-demand,place-checks-board-sets,waiting-rules}.ts",
      "src/lib/phoenix-crm/server/{place-match-groups,customer-match-groups,validation-reviews,place-checks-handoff,place-checks-wide-read}.ts",
      // The reviews' parts since the split of 23 Nov 2026: `validation-reviews.ts` re-exports them.
      "src/lib/phoenix-crm/server/validation-reviews/**",
      "src/components/phoenix-crm/{place-match-board,customer-match-board,shared-place-customers,shared-place-list,validated-place-list,validation-review-queue,validation-reviews-board,reopened-customer-list,place-check-done,place-check-restore}.tsx",
      // The four lists' own parts since the split of 23 Nov 2026 (what is read, and the decision).
      "src/components/phoenix-crm/{shared-place-customers,shared-place-list,validated-place-list,validation-review-queue}-{evidence,decision}.tsx",
      // The board's own parts since the rebuild (23 Nov 2026): the frame is `validation-reviews-board.tsx`,
      // and its hook, panels, header and tab strip live here. They load this module AND the desk's.
      "src/components/phoenix-crm/place-checks/**",
      "app/**/field-crm/validation-reviews/**",
      "app/api/phoenix-crm/validation-reviews/**",
      // The one-by-one review (owner, 2026-10-18): its shell, its pure slides, the integrity slide and
      // the read of the open cases it is built from.
      "src/components/place-review-deck/**",
      "src/lib/place-review-deck/**",
      "src/components/crm-integrity/integrity-review-slide.tsx",
      "app/api/admin/phoenix-crm/integrity/cases/**",
      "tests/place-review-deck*",
      "tests/phoenix-crm-{place-match-groups,customer-match-groups,shared-place-groups,refuse-validation,validation-review-filters,place-checks-in-overflow,sfe-place-checks,place-checks-on-demand,place-checks-first-read,waiting-oldest-first,validation-left-items}*",
      // The Master List (owner, 2026-10-26): one profile per real place, by region, area, brick and speciality.
      "src/lib/phoenix-crm/master-list.ts",
      "src/lib/phoenix-crm/server/master-list.ts",
      "src/components/phoenix-crm/master-list-board.tsx",
      "app/**/phoenix-crm/master-list/**",
      "tests/phoenix-crm-master-list*",
    ],
    keywords: ["place checks", "same place", "same customer", "place match", "polyclinic group", "bulk answer", "reject a customer", "approve after rejection", "district manager place checks", "master list", "master profile"],
    tables: ["phoenix_crm_place_match_answers", "phoenix_crm_master_decisions"],
  },
  // 🔴 SPLIT 2026-12-19, FOR THE FILE, NOT THE POINTER: `.claude/rules/phoenix-crm-place-checks.md` measured
  // 32,406 bytes against the 40,000 `MODULE_FILE_MAX_BYTES` cap. Two families with their own files move out:
  // "Review one by one" with the photo's quarter turn, and how the page loads and redraws (what the first read
  // sends, one re-read for a run of decisions, the saved mark, the phone's top). Every rule that decides,
  // hides a decider or a note, or sets who sees what stays in `phoenix-crm-place-checks`, which KEEPS EVERY
  // GLOB IT HAD, so a file of either family loads the PAIR.
  {
    id: "phoenix-crm-place-review-deck",
    title: "Phoenix CRM — Place checks' Review one by one and the photo's quarter turn",
    scope: "The full-screen Review one by one on Place checks: the board's own controls on a slide, what it counts as held, what it opens on, and the quarter turn every Place checks photograph takes as a view.",
    globs: [
      "src/components/place-review-deck/**",
      "src/lib/place-review-deck/**",
      "src/components/crm-integrity/integrity-review-slide.tsx",
      "src/components/ui/{photo-rotation,photo-zoom-to-part}.ts",
      "src/components/phoenix-crm/photo.tsx",
      "src/lib/phoenix-crm/sign-spot.ts",
      "src/lib/phoenix-crm/server/{photos,small-photos,sign-spot}.ts",
      "scripts/phoenix-crm-small-photos.ts",
      "tests/{place-review-deck,photo-rotation,phoenix-crm-photo-tools}*",
    ],
    keywords: ["review one by one", "review deck", "rotate the photo", "quarter turn"],
    tables: [],
  },
  {
    id: "phoenix-crm-place-checks-speed",
    title: "Phoenix CRM — how Place checks loads and redraws",
    scope: "What the Place checks page sends first and reads after it is on screen, one re-read for a run of decisions, the saved mark every control and tab hears, and the phone's first screen.",
    globs: [
      "src/lib/phoenix-crm/{place-checks-on-demand,place-checks-board-sets}.ts",
      "src/lib/phoenix-crm/server/{place-checks-handoff,place-checks-wide-read}.ts",
      "src/components/phoenix-crm/{place-check-reread,place-check-marks}.ts",
      "src/components/phoenix-crm/place-check-done.tsx",
      "src/components/phoenix-crm/place-checks/section.tsx",
      "tests/phoenix-crm-place-checks-{first-read,on-demand,audit-fixes}*",
    ],
    keywords: ["place checks speed", "place checks first read", "re-read", "saved mark"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-11-19, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `phoenix-crm-place-checks`
  // sat at about 3,990 of its 4,000-byte pointer margin, and the send-back rule ("Keep earlier distances",
  // owner, 19 Nov 2026) took it to 4,130. How a validation is DECIDED — who may approve or reject and when,
  // what a decision names and says, a bulk answer, a rejection taken back, the button a saved decision
  // releases and what a send-back changes — is one family, so it moves together. `phoenix-crm-place-checks`
  // KEEPS EVERY GLOB IT HAD, so a decision file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "phoenix-crm-place-decisions",
    title: "Phoenix CRM — deciding a validation on Place checks: who decides, what it says, what a send-back changes",
    scope: "How a validation is decided on Place checks — who may approve or reject it and when, the Super Admin's lock on what he approved or rejected, the decider's name and time, a comment written with a decision, a bulk answer, a rejected polyclinic taken back, the button a saved decision releases, and what a send-back changes and keeps.",
    globs: [
      "src/lib/phoenix-crm/server/{validation-reviews,line-twins,shared-places}.ts",
      // The reviews' parts since the split of 23 Nov 2026: `validation-reviews.ts` re-exports them.
      "src/lib/phoenix-crm/server/validation-reviews/**",
      "src/components/phoenix-crm/{place-check-done,place-check-restore}.tsx",
      "app/api/phoenix-crm/validation-reviews/**",
      "tests/phoenix-crm-{refuse-validation,sfe-place-checks,line-twins}*",
    ],
    keywords: ["send-back", "keep earlier distances", "reject after approval", "decided by filter", "decision comment", "sent-back customer"],
    tables: [],
  },
  // 🔴 NEW, 23 Nov 2026, WITH THE REBUILD OF THE PAGE (owner: "REBUILD FROM SCRATCH"), AND A MODULE OF ITS OWN
  // FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: the four place-check modules stood at 2,925, 1,975,
  // 2,220 and 2,607 bytes of the 4,000-byte pointer margin, and the rebuild teaches eight rules at once. How
  // the page SORTS and COUNTS what waits — the two lanes, the one waiting number, the four verbs, the view
  // kept in the address, the advice kept with each decision and the one group the system approves by itself
  // — is one family, so it starts together. `phoenix-crm-place-checks` gains the new folder's glob, so a
  // panel file loads the PAIR; a lane rule lives here, a rule about what a list draws stays there.
  {
    id: "phoenix-crm-place-check-desk",
    title: "Phoenix CRM — the Place checks desk: two lanes, one waiting number, and what the system approves by itself",
    scope: "How the rebuilt Place checks page sorts and counts what waits for the Super Admin — the Ready and Your call lanes, the one waiting number in one unit, the four verbs, the view kept in the address, the advice kept with every decision and its 30-day agreement, and the sign-wins group the system approves by itself until it is taken back too often.",
    globs: [
      "src/lib/phoenix-crm/{place-check-lanes,place-check-address,place-check-layout,place-check-stored-advice,sign-wins-rules,decision-stamp}.ts",
      "src/lib/phoenix-crm/server/{sign-wins,stored-advice}.ts",
      "src/components/phoenix-crm/place-checks/**",
      "tests/phoenix-crm-{place-check-lanes,sign-wins}*",
      "tests/support/place-check-*",
    ],
    keywords: ["ready lane", "your call lane", "sign wins", "approved by the system", "waiting number", "agreement meter", "approve after all", "reject after all"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-10-19, FOR THE SAME REASON AGAIN: `phoenix-crm-validation` measured a 4,144-byte
  // pointer against the 4,000 margin the moment the AM short forms and the new-photo advice taught their
  // rules. How the signboard READER reads a photo and judges it against the list — the nightly pass, the
  // one-read-per-photo budget, the quorum and short forms, a person's name, the re-read script and the
  // two-reading flag — is one family, so it moves together. `phoenix-crm-validation` KEEPS EVERY GLOB IT
  // HAD (and the golden signboard rule itself), so a signboard file loads the PAIR and nothing that used
  // to arrive stops arriving.
  {
    id: "phoenix-crm-signboard",
    title: "Phoenix CRM — the signboard reader: reading a photo and judging it against the list",
    scope: "How the signboard reader reads a place's photo and judges it against the customer list — the nightly pass and its budget, one read per photo, every sign in the frame, the facility quorum and the list's short forms, a person's name, the advice on a sign, the re-read script and the two-reading flag.",
    globs: [
      "src/lib/phoenix-crm/{signboard-rules,signboard-name-spelling,place-check-advice,place-check-advice-kinds}.ts",
      "src/lib/phoenix-crm/server/{signboard-check,signboard-sweep,signboard-holds}.ts",
      "src/components/phoenix-crm/signboard-retake-screen.tsx",
      "app/api/phoenix-crm/list/places/signboard/**",
      "scripts/phoenix-crm-reread-signboards.mjs",
      "tests/phoenix-crm-{signboard-check,held-signboard,place-check-advice}*",
    ],
    keywords: ["signboard reader", "unreadable sign", "re-read", "one read per photo", "short form", "quorum", "new photo asked", "sign advice"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-11-14, FOR THE SAME REASON A THIRD TIME: `phoenix-crm-validation` sat at about 3,990 of
  // its 4,000-byte pointer margin, and the four rules of the validation audit took it to 4,335. The
  // building a rep captures once and seats customers in — one timetable for it, the read at the door and
  // at night, a held or exempt building, the Super Admin's seating, and a customer kept in on a place of
  // his own — is one family, so it moves together. `phoenix-crm-validation` KEEPS EVERY GLOB IT HAD, so a
  // polyclinic file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "phoenix-crm-polyclinic",
    title: "Phoenix CRM — the polyclinic: one building, one timetable, and seating in it",
    scope: "The shared place a rep captures once and seats customers in — one building and one timetable, the timetable read at the door and again at night, a held or exempt building, the Super Admin's seating, who sees a building, and a customer who stays in on a place of his own.",
    globs: [
      "src/lib/phoenix-crm/{schedule-rules,shared-place-rules,failing-timetable-rules,timetable-other-photos,timetable-suggestions}.ts",
      "src/lib/phoenix-crm/server/{venue-timetable,schedule-check,shared-places,failing-timetables,timetable-other-photos,timetable-suggestions,timetable-hours}.ts",
      "src/components/phoenix-crm/{seat-in-venue-screen,venue-timetable-screen,shared-place-screens,failing-timetables-panel,timetable-suggestion-board}.tsx",
      "app/api/phoenix-crm/shared-places/**",
      "app/api/phoenix-crm/validation-reviews/timetable-suggestions/**",
      "app/api/phoenix-crm/list/places/seat/**",
      "tests/phoenix-crm-{seat-in-venue,shared-place,validation-audit,failing-timetables,timetable-other-photos,timetable-suggestions}*",
    ],
    keywords: ["seat in a building", "building timetable", "held building", "no timetable", "timetable photo", "seated customer", "named on a timetable"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-10-09, FOR THE SAME REASON AS THE THREE ABOVE: `phoenix-crm` reached 33 rules and its
  // injected pointer measured 4,064 bytes against the 4,000 margin `tests/module-memory.test.ts` holds, the
  // moment the pharmacy's own pin added its rule. The manager-facing reports and boards and the ARITHMETIC
  // behind each figure are one family — the exceptions board's working days, brick coverage keyed by line,
  // plan vs actual, counting visits through the KPI view, the tracking sheet and workbook, and the catalogue
  // every report must be offered through — so they move together. `phoenix-crm` keeps every glob it had, so a
  // file here loads the pair and nothing that used to arrive stops arriving.
  {
    id: "phoenix-crm-reports",
    title: "Phoenix CRM — the reports, the boards and how every figure is counted",
    scope: "The manager-facing reports, the exceptions board and the 06:55 digest's figures, and the arithmetic behind each — working days, brick coverage keyed by line, plan vs actual, counting visits through the KPI view, the tracking sheet and the workbook, and the report catalogue.",
    globs: [
      "src/lib/phoenix-crm/{brick-report,daily-plan-report,exceptions,report-guide,report-rules,samples-report,team-calendar}.ts",
      "src/lib/phoenix-crm/server/{brick-report,daily-digest,daily-plan-report,exceptions,insight-reports,reports,reports-workbook,team-calendar}.ts",
      "src/components/phoenix-crm/calendar-tab.tsx",
      "app/api/phoenix-crm/reports/**",
      "tests/phoenix-crm-{brick-coverage-report,daily-digest,daily-plan-report,exceptions,insight-reports,report-comparison,reports-export,wave2-reports,no-visit-streak}*",
      "src/lib/phoenix-crm/server/team-visits.ts",
      "src/lib/crm/{weekly-sheet,weekly-sheet-summary,weekly-sheet-workbook,account-doctor-notes}.ts",
      "src/lib/employee-portal/regional-team-reports.ts",
      "src/components/crm/regional/**",
      "src/lib/phoenix-crm/region-manager-groups.ts",
      "app/employee-portals/{team-visits,district-manager-plans,weekly-sheet}/**",
      "app/api/crm/weekly-sheet/**",
      "tests/regional-team-reports*",
      "src/lib/phoenix-crm/server/{team-visits-summary,team-visits-workbook}.ts",
      "app/api/crm/team-visits/**",
      "tests/team-visits-premium*",
      "src/lib/phoenix-crm/server/{district-plans-summary,district-plans-workbook}.ts",
      "app/api/crm/district-manager-plans/**",
      "tests/district-manager-plans-premium*",
      "tests/weekly-sheet-premium*",
    ],
    keywords: ["exceptions board", "working day", "call rate denominator", "brick coverage", "plan vs actual", "tracking sheet", "reports workbook", "report catalogue", "report guide", "daily digest figures"],
    tables: [],
  },
  // 🔴 SPLIT, 2 Nov 2026, FOR THE POINTER AGAIN: `phoenix-crm` stood at 33 rules and 3,964 bytes of the 4,000
  // margin `tests/module-memory.test.ts` holds, so the speed root cause's one rule (the List and Add Visit mint
  // through the planners' throttle) would have reddened `validate`. The reference list is one family — which
  // customers a rep's seat carries by right, how a doctor he adds himself is found and named, and when the mint
  // that keeps the list current runs — so its two rules move here with the new one. `phoenix-crm` keeps every
  // glob it had, so a list file loads the pair and nothing that used to arrive stops arriving.
  // Account: `docs/module-memory.md`, "Limits".
  // 🔴 SPLIT 2026-12-19, FOR THE REASON `phoenix-crm-approvals` RECORDS: the List's light-open rule took
  // `phoenix-crm` to a 4,018-byte pointer against the 4,000 margin. It lives here; `phoenix-crm` keeps every
  // glob it had, so a List file loads the PAIR.
  {
    id: "phoenix-crm-list-speed",
    title: "How fast the Phoenix CRM List, Team and Plan tabs open",
    scope: "How fast the Phoenix CRM List, Team and Plan tabs open on a weak signal: what each tab downloads first, the screens a tap opens, which follow through list-flow-screens.ts and team-flow-screens.ts, and the light rule files the plan board reads instead of the heavy ones.",
    globs: [
      "src/components/phoenix-crm/list-tab.tsx",
      "src/components/phoenix-crm/list-flow-{load,screens}.ts",
      "src/components/phoenix-crm/list-screen-kit.ts",
      "src/components/phoenix-crm/request-order.ts",
      "src/components/phoenix-crm/team-flow-{load,screens}.ts",
      "tests/phoenix-crm-list-light-open*",
      "tests/phoenix-crm-team-light-open*",
      "src/lib/phoenix-crm/{shared-place-cap,full-name-words}.ts",
      "tests/phoenix-crm-plan-light-open*",
    ],
    keywords: ["list slow", "shrink the list", "team slow", "shrink the team", "plan slow", "shrink the plan", "weak signal", "list screens", "list download"],
    tables: [],
  },
  {
    id: "phoenix-crm-reference-list",
    title: "Phoenix CRM — the reference list: the seat's customers and the mint that keeps them current",
    scope: "Which customers a rep's seat carries by right (phoenix_crm_seat_reference), how a doctor he added himself is matched and named, and when the reference mint runs — the List, Add Visit and the planners through the five-minute throttle, missed records every time.",
    globs: [
      "src/lib/phoenix-crm/server/{list,visits,missed-records}.ts",
      "app/api/phoenix-crm/list/route.ts",
      "app/api/phoenix-crm/visits/form/**",
      "supabase/migrations/*{seat_reference,add_path,name_row}*",
      "tests/phoenix-crm-{add-path-name-row,board-reads,doctor-once,reference-mint-throttle}*",
    ],
    keywords: ["reference list", "reference customers", "seat reference", "reference mint", "ensureReferenceCustomers", "doctor already on list", "territory list"],
    tables: ["phoenix_crm_seat_reference"],
  },
  // 🔴 SPLIT, 2026-10-12, FOR THE SAME REASON AS THE FOUR ABOVE — but this time the pointer was pushed over
  // by SHORTENING rules, not by adding one. The ten longest rule bullets in the repo were split at their own
  // clause boundaries so the 1,200-byte gate has real headroom again (52 long of 538 → 42 of 559, against a
  // ceiling of 55), and every new bullet contributes its own headline: `phoenix-crm` went from 30 rules at
  // 3,707 bytes to 37 at 4,303, over the 4,000 margin `tests/module-memory.test.ts` holds. What a rep
  // RECORDS on a visit is one family — the form and its folded steps, the 02:00 day, the pharmacy call, who
  // was on a double, the Super Admin's correction and the call prep that reads it back — so it moves
  // together. `phoenix-crm` keeps every glob it had, so a visit file loads the pair and nothing that used to
  // arrive stops arriving. Account: `docs/module-memory.md`, "Limits".
  {
    id: "phoenix-crm-visits",
    title: "Phoenix CRM — the visit a rep records: the form, the day, the pharmacy call",
    scope: "What a rep records on a visit and when: the Add-visit form and its folded steps, the start-work confirmation, the 02:00 visit-day boundary and the no-past-day rule, the objection and next step, the pharmacy visit and the pharmacy he adds himself, who was on a double visit, the Super Admin's correction, and the call prep that reads it all back.",
    globs: [
      "src/lib/phoenix-crm/{best-order-rules,call-prep,day-activities,day-detail,day-start-rules,double-visit-request-rules,last-visit-products,pharmacy-call-rules,pharmacy-details-rules,sign-photo-request,today-rules,visit-ask-rules,visit-company,visit-detail-edit-rules,visit-edit-rules,visit-kind-labels,visit-location-words,visit-outbox,visit-outcome,visit-resend-rules,visit-rollup-rules}.ts",
      "src/lib/phoenix-crm/server/{best-order,call-prep,double-visit-requests,pharmacy-details,visit-asks,visit-detail-edit,visit-edit,visit-locations,visit-resend-log,visit-rollup,visits}.ts",
      "src/components/phoenix-crm/{add-pharmacy,best-order-list,call-prep-panel,double-visit-question,double-visit-requests,pharmacy-code-location,pharmacy-details,sign-photo-ask,unplanned-visit-card,visit-asks,visit-company-picker,visit-customer-picker,visit-detail-panel,visit-edit-panel,visit-log-form,visit-outbox-note,visit-outbox-runner,visit-start,visits-tab}.tsx",
      "src/components/phoenix-crm/{visit-flow-load,visit-flow-screens,visit-outbox-client,visit-outbox-engine,visit-type-label}.ts",
      // The "Best order" button (owner, 15 Dec 2026) — the rep's day and the manager's day.
      "src/components/phoenix-crm/manager-best-order.tsx",
      "src/components/employee-portal/rep-best-order.tsx",
      "src/lib/routing/visit-order.ts",
      "app/api/phoenix-crm/{today,manager-day}/best-order/**",
      "tests/visit-order*",
      "app/api/phoenix-crm/{call-prep,double-visit-requests,visit-asks,visit-detail,visit-edit,visit-resend-report,visits}/**",
      "app/**/double-visit-requests/**",
      "supabase/migrations/*phoenix_crm_double_visit_requests*",
      "supabase/migrations/*phoenix_crm_visit_resend*",
      "supabase/migrations/*phoenix_crm_pharmacy_codes*",
      "src/lib/phoenix-crm/visit-device-rules.ts",
      "src/lib/phoenix-crm/server/visit-device.ts",
      "src/components/phoenix-crm/use-on-computer.ts",
      "tests/phoenix-crm-visit-from-phone-only*",
      "tests/phoenix-crm-{call-prep,countable-visits,double-visit-requests,first-visit,last-visit-products,one-tap-visit,pharmacy-calls,pharmacy-details,pharmacy-pin,pharmacy-visit-logged,queued-evidence,visit-asks,visit-company,visit-dating,visit-detail-edit,visit-dwell,visit-form-ease,visit-organogram-titles,visit-outbox,visit-outcome,visit-product-manager,visit-resend-rules,visit-rollup,visit-sign-photo,visits-everywhere,visits-light-open}*",
    ],
    keywords: ["add visit", "visit form", "visit day", "call prep", "next step", "objection", "double visitor", "correct a visit", "started working", "visit retry", "waiting to send", "log it again"],
    tables: ["phoenix_crm_visits", "phoenix_crm_visit_resend_log"],
  },
  // 🔴 SPLIT 2026-12-19, FOR THE FILE, NOT THE POINTER: `.claude/rules/phoenix-crm-visits.md` measured 38,317
  // bytes against the 40,000 `MODULE_FILE_MAX_BYTES` cap, so the next rule would have failed the build. Two
  // families move out, each with its own folders: who goes on a visit (the companions, the product and training
  // managers offered, the double-visit request, the manager's chain visit) and the call prep with what comes
  // back from it (the next steps, tomorrow's call prep, Best order). By the rule that a split moves the SAFE
  // half, every rule that decides a count, a credit or a visit's day stays in `phoenix-crm-visits`, and
  // `phoenix-crm-visits` KEEPS EVERY GLOB IT HAD, so a file of either family loads the PAIR and nothing that
  // used to arrive stops arriving. The files that SAVE who was on a visit (`server/visits.ts`,
  // `server/visit-edit.ts`, `server/manager-visit-details.ts`) are in the first child too, so its rules
  // arrive wherever that code is edited.
  {
    id: "phoenix-crm-visit-company",
    title: "Phoenix CRM — who goes on a visit: the companions, the managers offered, the double-visit request",
    scope: "Who a rep can take on a visit and how it is saved: phoenix_crm_visit_companions as the truth about who went, the product manager's own column, the training manager offered beside the product managers, a product manager's products standing on the last good read, the manager's chain visit with managers above him, and the double-visit request that can be edited and never cancelled.",
    globs: [
      "src/lib/phoenix-crm/{visit-company,visit-ask-rules,double-visit-request-rules}.ts",
      "src/lib/phoenix-crm/server/{visit-companions,visit-asks,double-visit-requests,visits,visit-edit,manager-visit-details}.ts",
      "src/components/phoenix-crm/{visit-company-picker,visit-asks,double-visit-question,double-visit-requests}.tsx",
      "app/api/phoenix-crm/{visit-asks,double-visit-requests}/**",
      "app/api/phoenix-crm/day-activities/companions/**",
      "app/**/double-visit-requests/**",
      "supabase/migrations/*phoenix_crm_double_visit_requests*",
      "supabase/migrations/*phoenix_crm_visit_any_companions*",
      "tests/phoenix-crm-{visit-company,visit-any-companions,visit-asks,visit-product-manager,training-manager-plan,double-visit-requests}*",
    ],
    keywords: ["visit companions", "who was on the visit", "chain visit", "double visit request", "product manager on a visit", "training manager on a visit"],
    tables: ["phoenix_crm_visit_companions"],
  },
  {
    id: "phoenix-crm-call-prep",
    title: "Phoenix CRM — the call prep, the next steps that come back, Best order",
    scope: "What the rep reads before and after his calls: every next step he records coming back to him, tomorrow's read-only call prep and which day counts as tomorrow, and the press-only Best order suggestion on the rep's and the manager's day.",
    globs: [
      "src/lib/phoenix-crm/{call-prep,commitments,best-order-rules}.ts",
      "src/lib/phoenix-crm/server/{call-prep,commitments,best-order}.ts",
      "src/components/phoenix-crm/{call-prep-panel,commitments-panel,best-order-list,manager-best-order}.tsx",
      "src/components/employee-portal/{rep-best-order,rep-best-order-view}.tsx",
      "src/lib/routing/visit-order.ts",
      "app/api/phoenix-crm/{call-prep,commitments}/**",
      "app/api/phoenix-crm/{today,manager-day}/best-order/**",
      "tests/{phoenix-crm-call-prep,phoenix-crm-commitments,visit-order}*",
    ],
    keywords: ["tomorrow's call prep", "next steps come back", "commitments", "best order"],
    tables: [],
  },
  {
    id: "prospection",
    title: "Phoenix CRM — Prospection: the free map of who a rep has not got yet",
    scope: "The map of hospitals, clinics and doctors in a rep's own area who are on none of our reps' lists (owner, 25 Dec 2026): the Overture file it is loaded from, how a place is sorted and which are left out, what each line is shown, how somebody we already have is recognised, how a rep's area and a manager's region are marked, and the two pages.",
    globs: [
      "src/lib/prospection/**",
      "src/components/prospection/**",
      "app/**/prospection/**",
      "scripts/prospect-places/**",
      "supabase/migrations/*prospect_places*",
      "tests/prospection.test.ts",
    ],
    keywords: ["prospection", "prospect", "prospects", "overture", "new doctors on the map"],
    tables: ["prospect_places"],
  },
  // 🔴 SPLIT, 6 Dec 2026, FOR THE SAME REASON AS THE ONES ABOVE: the owner's ruling that a pharmacy's details
  // are all or nothing (its name, one Pharma Overseas or Ibn Sina code, its captured location) was this
  // module's 33rd rule and measured its injected pointer at 4,167 bytes against the 4,000 margin
  // `tests/module-memory.test.ts` holds — and the module was already 114 bytes from it with 32. What a rep
  // records ABOUT A PHARMACY is one family — the pharmacy visit that needs no validation, the pharmacy he adds
  // himself, and what must be entered once anything about one is — and none of it touches the form's other
  // steps, the 02:00 day or the doubles, so it is the safe half to move. `phoenix-crm` and
  // `phoenix-crm-visits` keep every glob they had, so a pharmacy file loads all three and nothing that used
  // to arrive stops arriving. Account: `docs/module-memory.md`, "Limits".
  {
    id: "phoenix-crm-visit-pharmacy",
    title: "Phoenix CRM — the pharmacy on a visit: its visit, adding one, its details",
    scope: "What a rep records about a pharmacy: the pharmacy visit that is logged normally with no validation, the pharmacy a doctor's visit names, the pharmacy he adds himself, and the all-or-nothing details — its name, one Pharma Overseas or Ibn Sina code and its captured location — on Add visit, the visit's write-up and Add a pharmacy.",
    globs: [
      "src/lib/phoenix-crm/{pharmacy-call-rules,pharmacy-details-rules}.ts",
      "src/lib/phoenix-crm/server/pharmacy-details.ts",
      "src/components/phoenix-crm/{add-pharmacy,pharmacy-code-location,pharmacy-details,visit-detail-panel,visit-log-form}.tsx",
      "supabase/migrations/*phoenix_crm_pharmacy_codes*",
      "supabase/migrations/*phoenix_crm_add_pharmacy*",
      "supabase/migrations/*phoenix_crm_pharmacy_visit_logged_normally*",
      "tests/phoenix-crm-{pharmacy-calls,pharmacy-details,pharmacy-pin,pharmacy-visit-logged}.test.ts",
      "tests/phoenix-crm-add-pharmacy*",
      "src/lib/phoenix-crm/customer-potential-rules.ts",
      "src/lib/phoenix-crm/server/customer-potential.ts",
      "src/components/phoenix-crm/customer-potential.tsx",
      "src/lib/phoenix-crm/{potential-dashboard-rules,potential-progress-rules}.ts",
      "src/lib/phoenix-crm/server/{customer-potential-board,customer-potential-workbook,potential-dashboard,potential-territories}.ts",
      "src/components/phoenix-crm/{customer-potential-board-view,potential-summary,potential-detailed,potential-period,potential-progress}.tsx",
      "tests/phoenix-crm-customer-potential.test.ts",
      "src/lib/phoenix-crm/{potential-ranges-rules,fake-visit-share}.ts",
      "src/lib/phoenix-crm/server/potential-ranges.ts",
      "src/components/phoenix-crm/{potential-ranges,potential-ranges-parts,potential-range-customers,potential-range-visits}.tsx",
      "app/employee-portals/potential-summary/**",
      "app/(admin)/admin/phoenix-crm/potential-summary/**",
      "supabase/migrations/*phoenix_crm_potential_customer_rows*",
      "tests/phoenix-crm-potential-ranges.test.ts",
      "src/lib/phoenix-crm/{potential-sales-rules,same-shop-rules}.ts",
      "src/lib/phoenix-crm/server/potential-sales.ts",
      "src/lib/sales/closing-customer-products.ts",
      "src/components/phoenix-crm/potential-sales-view.tsx",
      "app/employee-portals/potential-sales/**",
      "app/(admin)/admin/phoenix-crm/potential-sales/**",
      "supabase/migrations/*closing_customer_products_for_pairs*",
      "tests/phoenix-crm-{potential-sales,potential-sales-one-read,same-shop}.test.ts",
      "src/lib/sales/same-shop-codes.ts",
      "supabase/migrations/*phx_same_shop_codes*",
      "supabase/migrations/*pharmacy_register*",
      "src/lib/phoenix-crm/approval-potential-rules.ts",
      "src/lib/approvals-hub/customer-potential.ts",
      "src/components/approvals-hub/customer-potential-approval-panel.tsx",
      "app/api/*/*/customer-potential/route.ts",
      "tests/phoenix-crm-approval-potential.test.ts",
      "src/lib/venues/{distributor-shop-location,distributor-shop-points}*",
      "src/lib/venues/shop-books.ts",
      "scripts/locate-distributor-shops.ts",
      "supabase/migrations/*distributor_shop_*",
      "tests/distributor-shop-location.test.ts",
    ],
    keywords: ["pharmacy visit", "add a pharmacy", "pharmacy code", "pharma overseas code", "ibn sina code", "pharmacy details", "pharmacy location", "pharmacy you took feedback from", "customer potential", "potential vs sales", "potential on the approval window"],
    tables: ["phoenix_crm_pharmacies", "phoenix_crm_pharmacy_codes", "distributor_shop_locations", "distributor_shop_candidates", "google_free_lookups"],
  },
  {
    id: "crm",
    title: "Field CRM analytics (iReports360) — visits, KPIs, reps lists and plans",
    scope: "The vendor CRM sync (iReports360), visits and call rates, coverage and frequency, Reps List, Reps Plans, KPIs, double visits, doctor lists, field activity.",
    globs: [
      "src/lib/{crm,crm-integrity,customer-360,customer-identity,customer-master,double-visit-analytics,visits-report,field-activity,weekly-planning}/**",
      "src/components/{crm,crm-integrity,customer-360,customer-identity,double-visit-analytics,double-visit-report,field-activity,weekly-planning}/**",
      "app/**/{crm,crm-integrity,crm-tools,field-crm,customer-360,double-visit-analytics,double-visit-data-integrity,double-visit-report,dv-planner,doctor-coverage,doctor-coverage-settings,doctor-list,doctor-list-changes,rep-doctor-lists,reps-list,reps-plans,kpis,field-activity,visit-entry,visits,plan-verification,weekly-plans,plans,my-list,contact-review}/**",
      "tests/*{crm,ireports,visit,reps-list,reps-plans,kpi,double-visit,doctor-list,coverage}*",
      "tests/dm-plan*",
      "supabase/migrations/*{crm,ireports,visit}*",
      // Phoenix Ranks (owner, 2026-10-05) — the shared rep board built on the KPIs board.
      "src/lib/rep-ranks/**",
      "src/components/rep-ranks/**",
      "app/**/ranks/**",
      "tests/*rep-ranks*",
      "supabase/migrations/*rep_ranks*",
    ],
    keywords: ["phoenix ranks", "rep ranks", "leaderboard", "ireports360", "ireports", "call rate", "reps list", "reps plans", "double visit", "doctor list", "coverage", "frequency", "kpis board", "crm sync", "visit type", "doctor list changes", "drop a doctor", "contact list"],
    tables: ["crm_", "ireports", "visit"],
  },
  // 🔴 SPLIT, 18 Dec 2026, THE FOURTH TIME `crm` HAS HIT THE POINTER MARGIN: Younis's rule took its injected pointer
  // to 4,155 bytes against the 4,000 `tests/module-memory.test.ts` holds. The manager's plain field sheets — the
  // Visits Report and Younis — are the clean cut: each borrows Field Activity's audience and reads Phoenix CRM's
  // visits, and neither is the vendor sync, the KPIs board or the plans the rest of `crm` is about.
  {
    id: "crm-field-reports",
    title: "Field reports — the Visits Report and Younis",
    scope: "The manager's plain field sheets on Phoenix CRM's visits: the Visits Report (one person over a range) and Younis (one rep's month, every doctor against every day), on screen and as Excel.",
    globs: [
      "src/lib/{visits-list,younis}/**",
      "src/components/{visits-list,younis}/**",
      "app/**/{visits-list,younis}/**",
      "tests/{visits-list,younis}*",
    ],
    keywords: ["younis", "visits report", "visits list", "visits-list", "month sheet", "days between visits", "freq & coverage", "freq. & coverage"],
    tables: [],
  },
  // 🔴 SPLIT, 2 Nov 2026, THE THIRD TIME `crm` HAS HIT THE POINTER MARGIN: the two board-read rules of the speed
  // root cause took its injected pointer from 3,849 to 4,152 bytes against the 4,000 `tests/module-memory.test.ts`
  // holds. HOW A BOARD READS is the clean cut — the minute-old shared copies (the contact roster, the open
  // assignments, the region → brick map, the trade counterparties), who may opt into one, the writes that drop
  // them, and the SQL functions that answer a board read in one statement — and none of it is read while editing
  // a call rate or a scoring rule. `crm` KEEPS EVERY GLOB IT HAD, so a board file loads the pair and nothing
  // that used to arrive stops arriving. The direct-order and marketing services load it too: they are two of
  // the writes that drop a copy. Account: `docs/module-memory.md`, "Limits".
  {
    id: "crm-board-reads",
    title: "Field CRM — how a board reads: the shared minute-old copies and the one-statement functions",
    scope: "The shared copies the Reps List, My List and the KPI boards read (the contact roster, the open assignments, the region → brick map, the trade counterparties), who may opt into a minute-old copy, the writes that drop one, and the SQL functions that answer a board read in one statement instead of a wave of chunks.",
    globs: [
      "src/lib/crm/{shared-windows,reps-list,reps-list-board,reps-weekly-plans-board,plan-board,contact-trade,rep-kpi-reports-data,region-brick,people-rows}.ts",
      "src/lib/cache/shared-read.ts",
      "src/lib/direct-orders/service.ts",
      "src/lib/marketing-requests/service.ts",
      "tests/{shared-read-cache,reps-list,phoenix-crm-board-reads,crm-reports-read-phoenix,kpi-line-in-one-read}*",
      "supabase/migrations/*{crm_contact_roster,phx_crm_board_reads,phx_crm_week_plans,phx_crm_people_reads}*",
    ],
    keywords: ["shared window", "shared read cache", "getOrLoadShared", "reuseRecentWindow", "contact roster", "open assignments", "trade counterparties", "region brick map", "board read", "one statement", "check-in pins"],
    tables: ["crm_contact_assignments"],
  },
  // 🔴 SPLIT, 3 Nov 2026, THE FOURTH TIME `crm` HAS HIT THE POINTER MARGIN: the settled-weeks rule took its injected
  // pointer to 4,078 bytes against the 4,000 `tests/module-memory.test.ts` holds. The FOCUS PANEL is the clean cut:
  // whose days it reads, the field set it leaves out and the one-hour copy it shares are one family, none of it is
  // money, and none of it is read while editing a call rate or a scoring rule. `crm` KEEPS EVERY GLOB IT HAD, so a
  // file of this panel loads the pair and nothing that used to arrive stops arriving. Account: `docs/module-memory.md`, "Limits".
  {
    id: "crm-double-visit-focus",
    title: "Field CRM — the double-visit focus panel on a manager's home",
    scope: "The double-visit panel on a District Manager's and a National Sales Manager's home: whose days it reads, the field set it leaves out, and the settled weeks it counts from a copy up to an hour old.",
    globs: [
      "src/lib/double-visit-analytics/service.ts",
      "src/lib/double-visit-analytics/warm-weeks.ts",
      "tests/private-calendar-double-visit-days*",
      "tests/double-visit-weeks-in-one-request*",
      "tests/manager-cards-waits*",
    ],
    keywords: ["double-visit focus", "focus panel", "double visit panel", "settled weeks", "withoutVisitDetail", "shareSettledWeeks", "getDoubleVisitPortalFocus", "double_visit_focus"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-23, FOR THE REASON `phoenix-crm-approvals` RECORDS, AND THE SECOND TIME `crm` HAS
  // HIT IT: its injected pointer measured 4,054 bytes against the 4,000-byte margin
  // `tests/module-memory.test.ts` holds, the moment the entry-days cache rule landed — the same squeeze
  // that cut the KPIs board out three days earlier. The SQL doors are the clean cut: how
  // `crm_visits_unified`, `crm_checkins_unified` and `phoenix_crm_countable_visits` are BUILT and read is
  // one family — which source wins a day, the entry days behind it, the exclusion, the partner slots, the
  // contact id all three doors emit — and none of it is read while editing a call rate or a Reps List
  // screen. `crm` KEEPS EVERY GLOB IT HAD, so a door file loads the PAIR and nothing that used to arrive
  // stops arriving. Both files are far from their 72,000-byte cap — two different limits, and this is the
  // small one.
  {
    id: "crm-unified-doors",
    title: "The CRM union doors — crm_visits_unified, crm_checkins_unified and the entry days",
    scope: "How the two union views are built and read: which source wins a day, the entry-days cache behind \"Phoenix wins the day\", the departed-agent exclusion, the two partner slots, the contact id all three doors emit, and the day-at-a-time scan that reads them.",
    globs: [
      "src/lib/crm/{reads,master,phoenix-work-evidence,phoenix-vendor-leftovers,phoenix-team-starts,phoenix-kpi-data}.ts",
      "supabase/migrations/*unified*",
      "supabase/migrations/*countable*",
      "supabase/migrations/*entry_days*",
      "supabase/migrations/*agent_crm_ids*",
      "supabase/migrations/*team_starts*",
      "supabase/migrations/*no_statistics*",
      "tests/phoenix-crm-{countable-visits,rep-entry-days-cache,vendor-leftovers,visits-everywhere}*",
      "tests/crm-agent-crm-ids-{cache,reconcile-heartbeat}.test.ts",
      "tests/phoenix-crm-team-starts-statistics.test.ts",
    ],
    keywords: ["crm_visits_unified", "crm_checkins_unified", "countable visits", "entry days", "phoenix wins the day", "unified door", "union view", "departed agent exclusion", "partner slot", "day-at-a-time scan"],
    tables: ["phoenix_crm_rep_entry_days_cache", "crm_agent_crm_ids_cache"],
  },
  // 🔴 SPLIT 2026-10-20, FOR THE REASON `rep-ranks` BELOW RECORDS: `crm`'s injected pointer measured
  // 4,029 bytes against the 4,000-byte margin the moment the KPIs board's manager rows landed (owner,
  // 2026-10-20: "every dm kpis is calculated based on his reps average and nsm based on dsms av"). The
  // KPIs board is the clean cut: its summary and three reports, their filters and the manager rows are
  // read while editing the board, never while editing an iReports360 sync or a doctor list. `crm` KEEPS
  // EVERY GLOB IT HAD, so a KPIs file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "crm-kpis",
    title: "KPIs — the board, its three reports and the manager rows",
    scope: "The KPIs board: the Summary and the Frequency, Coverage and Call Rate reports, their filters and links, and the manager rows built by averaging the rows beneath each manager.",
    globs: [
      "src/lib/crm/kpis*",
      "src/lib/crm/kpi-*",
      "src/components/crm/kpis*",
      "src/components/crm/kpi-*",
      "app/**/kpis/**",
      "tests/*kpi*",
    ],
    keywords: ["kpis board", "kpi reports", "manager rows", "reports to"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-12, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `crm` reached 34 rules
  // and its injected pointer measured 4,121 bytes against the 4,000-byte margin
  // `tests/module-memory.test.ts` holds, the moment the place-case rep-key rule landed. Phoenix Ranks is
  // the clean cut: it reads Phoenix CRM only, it has its own folders, pillars, windows, insignia and
  // certificate, and none of its rules are read while editing an iReports360 sync or a doctor list.
  // `crm` KEEPS EVERY GLOB IT HAD, so a ranks file loads the PAIR and nothing that used to arrive stops
  // arriving. The file itself was at 71% of its 72,000-byte cap — two different limits, and this is the
  // small one.
  {
    id: "rep-ranks",
    title: "Phoenix Ranks — the rep board, its pillars and the certificate",
    scope: "The shared rep ranking built on Phoenix CRM only: the pillars and what each divides by, the five windows, who sees whose breakdown, the nightly rebuild, the ladder, the insignia and the certificate.",
    globs: [
      "src/lib/rep-ranks/**",
      "src/components/rep-ranks/**",
      "app/**/ranks/**",
      "app/api/cron/rep-ranks/**",
      "tests/*rep-ranks*",
      "tests/rep-rank*",
      "supabase/migrations/*rep_ranks*",
    ],
    keywords: ["phoenix ranks", "rep ranks", "integrity pillar", "pillar", "insignia", "rank certificate", "standings", "ladder", "field accuracy", "am start"],
    tables: ["rep_rank_standings"],
  },
  // 🔴 SPLIT 2026-10-18, FOR THE REASON `rep-ranks` ABOVE RECORDS: `crm`'s injected pointer measured 4,116
  // bytes against the 4,000-byte margin the moment the Group Product Manager's half-day rule landed. The
  // legacy Weekly / Monthly Plan form (the Plans tab, `employee_plan_headers`) is the clean cut: its
  // workweek, completeness and week-key rules are read while editing that form, never while editing an
  // iReports360 sync or a KPI board. `crm` KEEPS EVERY GLOB IT HAD, so a weekly-planning file loads the PAIR.
  {
    id: "weekly-planning",
    title: "Weekly and Monthly Plan — the Plans tab form",
    scope: "The legacy Weekly / Monthly Plan form in the portal Plans tab: each role's workweek, which days and halves must be planned before submit, week keys and deadlines, and its approval chain.",
    globs: [
      "src/lib/weekly-planning/**",
      "src/components/employee-portal/plans-{workspace,history}.tsx",
      "tests/{plan-workweek-linkage,plan-slot-merge,weekly-plan-*,weekly-planning-*,weekly-plans-*}*",
    ],
    keywords: ["weekly plan", "monthly plan", "plans tab", "workweek", "full day", "half day", "am only", "pm only", "week key"],
    tables: ["employee_plan_"],
  },
  // 🔴 SPLIT 2026-10-15, FOR THE REASON `rep-ranks` ABOVE RECORDS: `crm` reached 31 rules and its
  // injected pointer measured 4,101 bytes against the 4,000-byte margin `tests/module-memory.test.ts`
  // holds, the moment the one-read rule for `crm_contact_master_refresh` landed. The doctor list is the
  // clean cut: `crm_contact_master_refresh` and the contact-list service are one mechanism with its own
  // files, its own cron route and its own tests, and none of its rules are read while editing a call
  // rate, a KPI board or a double visit. `crm` KEEPS EVERY GLOB IT HAD, so a doctor-list file loads the
  // PAIR and nothing that used to arrive stops arriving. The FILE was at 70% of its 72,000-byte cap —
  // two different limits, and this is the small one.
  {
    id: "crm-doctor-lists",
    title: "Doctor lists — the contact master, its refresh and the list changes",
    scope: "crm_contacts and crm_contact_assignments: the hourly contact-master refresh and its five assignment passes, the per-team hand-over from the vendor list to the Phoenix CRM list, and the doctor-list change requests.",
    globs: [
      "src/lib/crm/contact-lists/**",
      "src/lib/crm/contact-lists.ts",
      "src/lib/crm/contact-master.ts",
      "src/lib/crm/phoenix-team-starts.ts",
      "app/**/{doctor-list,rep-doctor-lists,my-list}/**",
      "tests/*{contact-master,contact-list,doctor-list}*",
      "supabase/migrations/*contact_master*",
      "supabase/migrations/*contact_list*",
      "supabase/migrations/*contact_refresh*",
    ],
    keywords: ["doctor list", "contact master", "contact list", "contact assignments", "contact-lists cron", "doctor list changes", "drop a doctor", "regrade", "hand the vendor list over", "fifth pass"],
    tables: ["crm_contacts", "crm_contact_assignments"],
  },
  // 🔴 SPLIT 2026-10-19, FOR THE REASON `crm-doctor-lists` ABOVE RECORDS: `crm` was at 3,952 bytes with
  // 31 rules, 48 under the 4,000-byte margin `tests/module-memory.test.ts` holds, so no new rule of any
  // length fitted, and the restart-marker hold took it to 4,116. The poller's schedule is the clean
  // cut: the in-process loop, the deep runs it times and the markers a restart reads back are one
  // mechanism with its own files and tests, and none of its rules are read while editing a call rate,
  // a KPI board or a double visit. `crm` KEEPS EVERY GLOB IT HAD, so a poller file loads the PAIR and
  // nothing that used to arrive stops arriving.
  {
    id: "crm-sync",
    title: "Field CRM sync — the retired iReports360 sync's record, the cutover switch and the housekeeping timer",
    scope: "What outlived the iReports360 sync: the vendor sync-run log and its history panel, the cutover and retirement switch (crm_cutover), the in-process host guards, and the CRM housekeeping timer (contact-master refresh, probation double-visit capture). The poller and every vendor call were removed on 6 November 2026.",
    globs: [
      "src/lib/crm/{sync-run-groups,cutover,housekeeping-scheduler,vendor-row-types}.ts",
      "src/lib/platform/in-process-host.ts",
      "tests/crm-cutover.test.ts",
    ],
    keywords: ["live poller", "crm poller", "ireports360 retired", "vendor sync retired", "housekeeping timer", "in-process host", "sync run log", "retire the vendor"],
    tables: ["ireports360_visits_sync_runs"],
  },
  {
    id: "marketing",
    title: "Marketing requests, venues, pharmacies and ROI",
    scope: "Marketing requests and approvals, venue and pharmacy validation, distributor codes, customer-pharmacy links, verified captures, market awareness, marketing ROI.",
    globs: [
      "src/lib/{marketing-requests,venues,pharmacy-master,pharmacy-search,customer-pharmacy-mapping,verified-captures,market-awareness,sales-marketing-intelligence,evidence}/**",
      "src/components/{marketing-requests,venues,pharmacy-master,pharmacy-search,customer-pharmacy-mapping,market-awareness,sales-marketing-intelligence,validation}/**",
      "app/**/{marketing-requests,archived-marketing-requests,marketing,marketing-roi,marketing-roi-report,marketing-roi-tracker,roi,roi-tracker,pharmacy-master,pharmacy-search,customer-pharmacy-mapping,customer-links,verified-captures,market-awareness,roi-dashboard}/**",
      "tests/*{marketing,venue,pharmacy,wholesaler,customer-pharmacy,verified-capture,roi}*",
      "supabase/migrations/*{marketing,venue,pharmacy}*",
    ],
    keywords: ["marketing request", "marketing requests", "venue", "venues", "pharmacy code", "distributor code", "makhzan", "wholesaler", "marketing roi", "verified capture", "صيدلية"],
    tables: ["marketing_", "venue", "pharmacy", "customer_pharmacy"],
  },
  {
    id: "pharmacy-register",
    title: "Pharmacy register — one pharmacy across every distributor, and its Sato code",
    scope: "Which codes of the distributors' lists are one pharmacy, the Sato code that pharmacy gets, the nightly run that adds new codes, the pairs that wait for the Super Admin, and the Pharmacy Master screen that shows it.",
    globs: [
      "src/lib/pharmacy-register/**",
      "src/components/pharmacy-master/pharmacy-register-*",
      "app/(admin)/admin/pharmacy-master/**",
      "app/api/pharmacy-register/**",
      "app/api/cron/pharmacy-register/**",
      "supabase/migrations/*pharmacy_register*",
      "tests/pharmacy-register*",
      "scripts/pharmacy-register/**",
      "docs/pharmacy-register-witnesses.md",
    ],
    keywords: ["pharmacy register", "pharmacy master", "to confirm", "pairs that wait", "location code", "gln", "sato code", "same pharmacy", "distributor codes of a pharmacy", "link the pharmacies"],
    tables: ["pharmacy_register"],
  },
  // 🔴 SPLIT 2026-11-03, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: the nightly pharmacy-code
  // sync's rule took `marketing` to 4,074 bytes of pointer, over the 4,000-byte margin. How a distributor
  // code reaches the sales master is the clean cut: the resolver, not-found codes and the sync are one
  // family, read apart from a request's approval or a venue's validation. `marketing` KEEPS EVERY GLOB IT
  // HAD, so these files load the PAIR and nothing that used to arrive stops arriving.
  {
    id: "marketing-pharmacy-codes",
    title: "Marketing pharmacy codes — the resolver, not-found codes and the nightly sync",
    scope: "How a distributor code on a marketing pharmacy reaches the sales master: the code resolver, why a code reads not found, typos against geography, zero padding, and the nightly pharmacy-code sync with its hidden vendors.",
    globs: [
      "src/lib/marketing-requests/sales-code-sync*",
      "app/api/cron/marketing-pharmacy-code-sync/**",
      "tests/marketing-pharmacy-code-sync*",
      "supabase/migrations/*marketing_pharmacy*",
      "src/lib/marketing-requests/master-recheck*",
      "app/api/marketing-requests/pharmacy-code-recheck/**",
      "src/components/employee-portal/marketing-pharmacy-code-recheck-panel*",
      "tests/marketing-pharmacy-code-recheck*",
      "src/lib/marketing-requests/code-suggestion*",
      "app/api/marketing-requests/pharmacy-code-suggestions/**",
      "src/components/employee-portal/marketing-pharmacy-code-suggestions-panel*",
      "tests/marketing-code-suggestions*",
    ],
    keywords: ["typed pharmacy code", "code suggestion", "pharmacy code sync", "pharmacy code re-check", "master re-check", "pharmacy-code sync", "hidden vendor", "not found code", "code resolver", "marketing_pharmacy_distributor_codes"],
    tables: ["marketing_pharmacy_distributor_codes"],
  },
  // The Super Admin's edit of a customer on file (owner, 2026-11-25), its own module because
  // `marketing`'s pointer has no room. The service and tests also match `marketing`'s globs.
  {
    id: "marketing-customer-edit",
    title: "Editing a marketing customer on file, and find-before-create on Save Validation",
    scope: "The Super Admin's Edit on Customer Check (name, speciality, phone, add a pharmacy by distributor code, remove one with a reason) and Save Validation attaching a pharmacy or CRM doctor already on file instead of copying it.",
    globs: [
      "src/lib/marketing-requests/customer-edit*",
      "src/components/marketing-requests/customer-edit-panel*",
      "app/api/marketing-requests/validated-customers/*/edit/**",
      "app/api/marketing-requests/validated-customers/*/pharmacies/**",
      "tests/marketing-customer-edit*",
    ],
    keywords: ["edit customer", "edit the customer", "add pharmacy to customer", "remove pharmacy from customer", "find before create", "duplicate customer on save", "saved twice"],
    tables: [],
  },
  // A-8's two sheets (owner, 2026-11-10), their own module rather than more globs on `marketing`,
  // whose pointer sits near its 4,000-byte margin. The migration and tests also match `marketing`'s
  // own globs, so those files load the pair.
  {
    id: "marketing-functions",
    title: "Monthly Marketing Functions and the Marketing Field Visit Feedback",
    scope: "The Product Manager's Monthly Marketing Functions sheet (eight categories, Planned and Actual, mid-month and end-of-month status, submit and review) and the Marketing Field Visit Feedback form with its rep tracking, in the Group Product Manager's own wording and colours.",
    globs: [
      "src/lib/marketing-functions/**",
      "src/components/marketing-functions/**",
      "app/**/{marketing-functions,marketing-feedback,marketing-field-feedback}/**",
      "tests/marketing-functions*",
      "supabase/migrations/*marketing_functions*",
    ],
    keywords: ["marketing functions", "monthly marketing functions", "field visit feedback", "marketing feedback", "call remarks", "rep tracking"],
    tables: ["marketing_function_months", "marketing_function_items", "marketing_field_feedback"],
  },
  {
    id: "clinical-trials",
    title: "Clinical Trials — competitor trials from ClinicalTrials.gov",
    scope: "The weekly read of the public ClinicalTrials.gov registry for each product's active ingredient and diseases, the words list, and the Clinical Trials screen in both shells.",
    globs: [
      "src/lib/clinical-trials/**",
      "src/components/clinical-trials/**",
      "app/**/{clinical-trials,clinical-trials-refresh}/**",
      "tests/clinical-trials*",
      "supabase/migrations/*clinical_trials*",
    ],
    keywords: ["clinical trials", "clinicaltrials.gov", "competitor trials", "trial registry"],
    tables: ["clinical_trial_watches", "clinical_trials", "clinical_trial_matches"],
  },
  {
    id: "market-watch",
    title: "Market Watch — Drug Authority notices and medicine news",
    scope: "The twice-daily read of the Egyptian Drug Authority's notices, GDELT's news files and their articles, Egypt's medicine prices and three regulators abroad; the names looked for around each product, however they are written; the bell, and the Market Watch screen in both shells, product by product.",
    globs: [
      "src/lib/market-watch/**",
      "src/components/market-watch/**",
      "app/**/market-watch/**",
      "tests/market-watch*",
      "supabase/migrations/*market_watch*",
    ],
    keywords: ["market watch", "drug authority", "recall notice", "gdelt", "medicine news", "fake packs", "medicine price", "competitor price", "egyptdwa"],
    tables: ["drug_authority_notices", "market_news", "market_watch_names", "market_watch_reads", "market_prices", "market_price_changes", "market_price_lookups", "market_reports"],
  },
  // 🔴 SPLIT 2026-10-16, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `marketing` had 85 bytes
  // of pointer left under the 4,000-byte margin `tests/module-memory.test.ts` holds (3,915), and the
  // hourly fact rebuild's period-read rule took it to 4,085. The ROI half is the clean cut — the verdict
  // and its three copies, the fact rebuild, the Tracker, the Coverage Report and the Manager Scorecard
  // are one family and none of it is read while editing a venue, a pharmacy code or a licence.
  // `marketing` KEEPS EVERY GLOB IT HAD, so an ROI file loads the PAIR and nothing that used to arrive
  // stops arriving. The file itself was at 69% of its 72,000-byte cap — two different limits, and this
  // was the small one.
  {
    id: "marketing-roi",
    title: "Marketing ROI — the fact rebuild, the verdict, the Tracker, the Coverage Report and the Scorecard",
    scope: "How a marketing request's return is measured and shown: the stored ROI facts and their hourly rebuild, the awaiting-data verdict and its copies, the ROI Tracker and its live stages, the Coverage Report, and the Manager Scorecard.",
    globs: [
      "src/lib/marketing-requests/{roi,coverage-report,manager-scorecard}*",
      "src/components/marketing-requests/{roi,coverage,marketing-roi,marketing-coverage,marketing-manager-scorecard}*",
      "app/**/{marketing-roi,marketing-roi-report,marketing-roi-tracker,roi-tracking,coverage-report,manager-scorecard,roi-refresh,roi-business-report,roi-tracker,roi-explain}/**",
      "tests/*{marketing-roi,marketing-coverage,marketing-manager-scorecard}*",
      "supabase/migrations/*marketing_roi*",
    ],
    keywords: ["roi tracker", "roi tracking", "marketing roi", "coverage report", "manager scorecard", "awaiting data", "roi facts", "roi refresh"],
    tables: ["marketing_roi_"],
  },
  // 🔴 SPLIT 2026-11-03, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: six new rules took `marketing`
  // past the 4,000-byte pointer margin. The doctor-list check and Finance Ageing are new surfaces, so
  // their rules start here. `marketing` keeps every glob it had, so a file here loads the pair.
  {
    id: "marketing-list-check",
    title: "Marketing doctor-list check and Finance Ageing",
    scope: "Whether each validated marketing customer is on the rep's own Phoenix CRM list: the verdict, the approval flag and two photos, the hourly pass, the board and its answers. Also the Finance Ageing page of requests waiting at Finance Execution.",
    globs: [
      "src/lib/marketing-requests/{crm-list-check,crm-doctor,finance-ageing,pharmacy-on-record,customer-photo,nearby-pharmacies,potential-pharmacies,pharmacy-search,pharmacy-code-recognition}*",
      "src/components/marketing-requests/{nearby-pharmacies,pharmacy-on-record,crm-doctor-proof,marketing-customer-photo,list-check,marketing-list-check,not-on-crm-list,marketing-finance-ageing}*",
      "app/**/{list-check,finance-ageing,marketing-list-check,customer-photo,nearby-pharmacies}/**",
      "scripts/marketing-list-check*",
      "tests/*{marketing-list-check,marketing-finance-ageing,marketing-crm-doctor,marketing-pharmacy-on-record,marketing-nearby-pharmacies,marketing-potential-pharmacies}*",
      "supabase/migrations/*marketing_customer_list_checks*",
    ],
    keywords: ["doctor list check", "doctor-list check", "list check", "on the rep's list", "two photos", "finance ageing", "signboard photo", "pharmacy on record", "nearby pharmacies"],
    tables: ["marketing_customer_list_checks"],
  },
  // 🔴 SPLIT 2026-11-13, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: the decide-and-cancel
  // locking rule (enterprise audit F-MKT-006) took `marketing`'s pointer to 4,128 bytes, over the
  // 4,000-byte margin. The approval chain's database functions — decide, cancel, reopen, resubmit — are
  // the clean cut. `marketing` KEEPS EVERY GLOB IT HAD, so a file here loads the PAIR.
  {
    id: "marketing-approval-chain",
    title: "Marketing approval chain — deciding, cancelling, reopening and resubmitting a request",
    scope: "The database functions that move a marketing request through its approval rungs (phx_decide_marketing_request_step, phx_cancel_marketing_request, the reopen and the resubmit) and the locks and status guards that keep two of them from overwriting each other.",
    globs: [
      "src/lib/marketing-requests/{cancel,reopen-rule}*",
      // Who may follow a request without a rung (owner, 2026-11-19) — the other half of "who decides".
      "src/lib/marketing-requests/product-watchers*",
      "app/employee-portals/marketing-requests/watching/**",
      "src/components/marketing-requests/marketing-watched-requests*",
      "tests/*marketing-product-watchers*",
      "tests/*{marketing-cancel-request,marketing-reject-terminalises,marketing-reopen-rejected-request,marketing-finance-requirement-on-approval,direct-orders-and-marketing-atomic}*",
      "supabase/migrations/*{marketing_decide,marketing_reject_terminalises,marketing_reopen_rejected,marketing_resubmit_atomic,marketing_refuse_self_approval,marketing_finance_requirement_on_approval}*",
    ],
    keywords: ["approval step", "approval rung", "decide marketing", "product watcher", "watched products", "cancel marketing request", "reopen marketing request", "resubmit marketing request", "phx_decide_marketing_request_step"],
    tables: ["marketing_request_approval_steps"],
  },
  // 🔴 SPLIT 2026-12-07, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: the Create form's
  // submit rule would have taken `marketing` to 4,042 bytes and `portal` (which holds the form's folder)
  // to 4,053, both over the 4,000-byte margin. The Create form is its own surface, so its rules start
  // here. `marketing` and `portal` keep every glob they had, so a file here loads all three.
  {
    id: "marketing-request-form",
    title: "Marketing request Create form — submitting a new request",
    scope: "The portal form a manager fills to raise a marketing request: its fields and their blockers, the submit button and what it tells the person, the offline queue, and where the new request shows afterwards.",
    globs: [
      "src/components/employee-portal/marketing-request-drafts*",
      "src/lib/marketing-requests/draft-blockers*",
      "app/api/marketing-requests/drafts/**",
      "tests/e2e/marketing-request-drafts*",
    ],
    keywords: ["save draft", "submit request", "marketing request form", "create a marketing request", "new marketing request"],
    tables: [],
  },
  // 🔴 SPLIT 2026-11-03, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: the careers-page rules took
  // `recruitment` to 4,295 bytes of pointer, over the 4,000-byte margin. The Job Posts page and the careers
  // page are the clean cut: none of it is read while working a candidate, a CV or an offer. `recruitment`
  // KEEPS EVERY GLOB IT HAD, so these files load the PAIR and nothing that used to arrive stops arriving.
  {
    id: "recruitment-job-posts",
    title: "Job Posts and the careers page — the picture, the Publish press and the guard",
    scope: "The Job Posts page: titles, the drawn picture and its designs, the Publish press that makes one satopharma.com careers card, the Close press, the Arabic saved per title, and the guard of the careers page against open requisitions.",
    globs: [
      "src/lib/recruitment/job-posts/**",
      "src/components/recruitment/job-post*",
      "app/api/recruitment/job-posts/**",
      "app/**/recruitment/job-posts/**",
      "tests/recruitment-job-post*",
    ],
    keywords: ["job post", "job posts", "careers page", "careers card", "publish to careers", "integration token", "apply route"],
    tables: ["ats_job_post_titles"],
  },
  // 🔴 SPLIT 2026-11-15, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: the "placed means position,
  // region and area" rule took `recruitment`'s pointer to 4,041 bytes, over the 4,000-byte margin. The
  // rebuilt `/recruitment` workspace — its tabs, Needs placing and the placing form, the one SQL filter,
  // Undo, the table and the opened CV — is the clean cut: its own folders under lib/components/api.
  // `recruitment` KEEPS EVERY GLOB IT HAD, so a workspace file loads the PAIR and nothing stops arriving.
  {
    id: "recruitment-workspace",
    title: "Recruitment — the /recruitment workspace, its tabs and Needs placing",
    scope: "The rebuilt /recruitment workspace: the role tabs and Needs placing, the placing form and what counts as placed, the one SQL filter behind every row and count, Undo, the Talent Acquisition fence, the table and the opened CV.",
    globs: [
      "src/lib/recruitment/workspace/**",
      "src/components/recruitment/workspace/**",
      "app/api/recruitment/workspace/**",
      "tests/recruitment-{workspace,role-tabs,ta-fence}*",
      "supabase/migrations/*{ats_workspace,ats_recruitment_workspace,needs_placing}*",
    ],
    keywords: ["needs placing", "placing form", "role tab", "recruitment workspace", "place this candidate", "save and place", "ats_workspace_filter"],
    tables: ["ats_candidate_placements"],
  },
  {
    id: "recruitment",
    title: "Recruitment, CVs and offers",
    scope: "Candidates and the ATS, CV intake (email and WhatsApp), CV database and lookup, screening, interviews, job offers, vacancies.",
    globs: [
      "src/lib/{recruitment,cv,offers,whatsapp-inbox,mailbox-monitor,zoom}/**",
      "src/components/{recruitment,cv,offers,whatsapp-inbox}/**",
      "app/**/{recruitment,recruitment-hiring,recruitment-candidates,recruitment-engagement,cv-database,cv-lookup,offers,interview-calendar,vacancies,intake-health,screening-questions,mailbox-monitor,whatsapp-inbox,whatsapp,whatsapp-connect}/**",
      "tests/*{recruitment,candidate,cv-,cv_,offer,ats,interview,whatsapp,vacanc,screening}*",
      "supabase/migrations/*{recruitment,candidate,ats_,offer,whatsapp,cv_}*",
    ],
    keywords: ["recruitment", "candidate", "candidates", "cv", "cvs", "job offer", "offer letter", "interview", "vacancy", "vacancies", "ats", "whatsapp cv", "screening", "توظيف"],
    tables: ["ats_", "recruitment", "candidate", "offer", "whatsapp", "cv_"],
  },
  // 🔴 SPLIT 2026-10-16, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `recruitment` reached 28
  // rules and its injected pointer measured 4,097 bytes against the 4,000-byte margin
  // `tests/module-memory.test.ts` holds, the moment the Product Manager question gate landed. The
  // INBOUND half is the clean cut: what an applicant is ASKED and READS — the bot's own words, its role
  // menu, the owner-worded screening questions with their show_if/end_on rules, and the public careers
  // form that renders the same set — is one family, and none of it is read while editing an offer
  // letter, a candidate's card or the interview calendar. `recruitment` KEEPS EVERY GLOB IT HAD, so an
  // inbound file loads the PAIR and nothing that used to arrive stops arriving. The file itself was far
  // under its 72,000-byte cap — two different limits, and this is the small one.
  {
    id: "recruitment-inbound",
    title: "Recruitment — the WhatsApp bot, the screening questions and the careers form",
    scope: "What an applicant is asked and reads: the WhatsApp classify flow and its role menu, the owner-worded auto-replies and screening questions, show_if/end_on, and the public careers application form.",
    globs: [
      "src/lib/recruitment/inbound/**",
      "src/lib/recruitment/applicant-email.ts",
      "app/api/public/apply/**",
      "app/api/webhooks/facebook/**",
      "app/**/screening-questions/**",
      "tests/*{whatsapp,screening,website-apply,facebook-lead,applicant-email}*",
      "supabase/migrations/*{whatsapp,screening,facebook_lead}*",
    ],
    keywords: ["whatsapp bot", "screening question", "screening questions", "auto reply", "auto-replies", "careers form", "careers page", "apply form", "role menu", "show_if", "end_on", "facebook lead", "facebook form", "lead form"],
    tables: ["ats_whatsapp_"],
  },
  // 🔴 SPLIT AGAIN 2026-10-18, for the same reason: the WhatsApp CV Archive rule took `recruitment`'s
  // pointer to 4,084 bytes against the 4,000-byte margin. The INTERVIEW CALENDAR is the next clean cut —
  // booking an interview and the role it names, the outcome panel and the outcome that settles itself
  // are one family, read while working the calendar and its interview files, not while editing an offer
  // or the pool. Its three rules moved VERBATIM; `recruitment` KEEPS EVERY GLOB IT HAD (its
  // `interview-calendar` app glob included), so an interview file loads the PAIR.
  {
    id: "recruitment-interviews",
    title: "Recruitment — the interview calendar and interview outcomes",
    scope: "The interview calendar: booking an interview and the role it is for, invitations, reminders and requests, and the outcome of an interview once it has happened.",
    globs: [
      "src/lib/recruitment/interview*",
      "src/components/recruitment/interview-calendar/**",
      "app/**/interview-calendar/**",
      "tests/*interview*",
    ],
    keywords: ["interview calendar", "interview outcome", "interview request", "interview requests", "interview invitation", "interview reminder", "book an interview"],
    tables: ["ats_interview"],
  },
  // 🔴 SPLIT 2026-10-18, THE SAME WAY: `recruitment` measured 4,139 bytes against the 4,000-byte margin
  // the moment the candidate-delete storage rule landed (28 rules, then 29). The OFFER LETTER is the
  // second clean cut — its designs, the email it fires, the mailboxes it may leave from and the hand-off
  // to the Employee Master are one family, and none of it is read while editing the pool, a candidate's
  // files or the interview calendar. `recruitment` KEEPS EVERY GLOB IT HAD, so an offer file loads the
  // PAIR and nothing that used to arrive stops arriving. The eight rules moved word for word.
  {
    id: "recruitment-offers",
    title: "Recruitment — the job offer letter, its email and the hand-off to the Employee Master",
    scope: "The job offer letter and its designs, the offer email and the mailboxes it may fire from, the candidate's accept and decline, and the offer-to-employee hand-off.",
    globs: [
      "src/lib/offers/**",
      "src/components/offers/**",
      "app/**/offers/**",
      "tests/*offer*",
      "supabase/migrations/*offer*",
    ],
    keywords: ["offer letter", "job offer", "offer email", "offer template", "offer letter design", "joining form", "accept button", "offer job titles"],
    tables: ["offer_"],
  },
  // 🔴 SPLIT 2026-12-17, FOR THE REASON `phoenix-crm-approvals` RECORDS: the Hiring Docs Tracker's rule would
  // have taken `recruitment-offers` to a 4,212-byte pointer against the 4,000-byte margin. The tracker is a
  // page of its own over the offers, so its rules live here; `recruitment-offers` KEEPS EVERY GLOB IT HAD,
  // so a tracker file loads the PAIR.
  {
    id: "recruitment-hiring-docs-tracker",
    title: "Recruitment — the Hiring Docs Tracker",
    scope: "The page Talent Acquisition reads to follow everyone sent an offer from December 2026: where each person stands and which joining papers are still owed.",
    globs: [
      "src/lib/offers/hiring-docs-tracker*.ts",
      "src/components/offers/hiring-docs-tracker.tsx",
      "app/**/hiring-docs-tracker/**",
      "tests/hiring-docs-tracker*",
    ],
    keywords: ["hiring docs tracker", "docs tracker", "papers still owed", "joining papers"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-23, THE SAME WAY: the CV-parsing limits rule (technical audit, P5-04) took
  // `recruitment`'s pointer to 4,143 bytes against the 4,000-byte margin. READING A CV FILE — its text,
  // the worker thread that bounds it, OCR, the rule pass and the model read — is one family, read while
  // working those engine files, never while editing the workspace, an offer or the calendar.
  // `recruitment` KEEPS EVERY GLOB IT HAD, so a CV-reading file loads the PAIR.
  {
    id: "recruitment-cv-reading",
    title: "Recruitment — reading a CV file: its text, OCR, the rule pass and the model read",
    scope: "How a CV file becomes fields: text extraction and its isolated worker thread, scanned-CV OCR, the free rule pass, the paid model read and its limits — and the size limits on a CV the application PDF opens.",
    globs: [
      "src/lib/recruitment/cv-*",
      "src/lib/recruitment/rule-extraction/**",
      "src/lib/recruitment/whatsapp-application-pdf.ts",
      "tests/*{cv-extraction,cv-text,rule-extraction}*",
    ],
    keywords: ["cv extraction", "cv parsing", "cv text", "pdf-parse", "mammoth", "ocr", "tesseract", "rule extraction"],
    tables: ["ats_candidate_cv_extractions"],
  },
  {
    id: "recruitment-mr-hiring",
    title: "Recruitment — Medical Rep hiring, the 8 November 2026 workflow",
    scope: "The Medical Rep hiring workflow from the WhatsApp CV to the offer: the derived step, the held CVs, the interview rounds (HR, DSM, RSM, HR Manager, NSM, joint final), step results, the NSM's recommendation and its hidden salary, the final decision, the Medical Rep Hiring page and the managers' \"My Medical Rep interviews\".",
    globs: [
      "src/lib/recruitment/mr-hiring/**",
      "src/components/recruitment/mr-hiring/**",
      "app/**/mr-hiring/**",
      "tests/*mr-hiring*",
      "supabase/migrations/*mr_hiring*",
    ],
    keywords: ["medical rep hiring", "mr hiring", "dsm feedback", "rsm interview", "nsm recommendation", "hiring journey", "held cv", "joint final"],
    tables: ["ats_mr_hiring_step_results", "ats_mr_hiring_recommendations"],
  },
  {
    id: "hiring-documents",
    title: "Hiring documents, contracts and company papers",
    scope: "The hiring pack, contracts, HR forms and papers, the Sato document identity on paper, seals and print marks, business cards, the spotlight sheet, PDFs and workbook exports.",
    globs: [
      "src/lib/{hiring-pack,hiring-documents,contracts,business-cards,email-signature,spotlight,pdf,export}/**",
      "src/components/{hiring-pack,hiring-documents,contracts,business-cards,email-signature,spotlight,phoenix-signature-card}/**",
      "app/**/{hiring-pack,hiring-documents,contracts,business-cards,business-card-requests,email-signature,spotlight,print}/**",
      "tests/*{hiring-pack,hiring-document,contract,hr-forms,business-card,email-signature,spotlight,house-identity,premium-identity,document-mark,pdf}*",
      ".claude/skills/hr-premium-identity/**",
    ],
    keywords: ["hiring pack", "hiring documents", "contract", "contracts", "hr forms", "business card", "business cards", "spotlight", "seal", "stamp", "document identity", "premium identity", "عقد"],
    tables: ["hiring_", "contract", "business_card", "spotlight"],
  },
  // SPLIT 2026-12-16: its rule took `hiring-documents` to 4,128 bytes of pointer, over the 4,000 margin.
  // That module keeps its `src/lib/pdf` glob, so these files load the pair.
  {
    id: "phoenix-record",
    title: "The Phoenix record — the look of a PDF report Phoenix issues",
    scope: "The design of a PDF report that Phoenix itself issues: its colours, page furniture, blocks and paginator, and which documents may wear it.",
    globs: [
      "src/lib/pdf/phoenix-record/**",
      "tests/phoenix-record*",
      ".claude/skills/phoenix-record-identity/**",
    ],
    keywords: ["phoenix record", "phoenix identity pdf", "pdf report look"],
    tables: [],
  },
  // SPLIT 2026-12-17, FOR THE REASON `phoenix-crm-approvals` RECORDS: the paper-signer rule took
  // `hiring-documents` to a 4,181-byte pointer against the 4,000 margin. The Spotlight sheet is the clean cut: its
  // own files and rules, never read while printing an HR paper. `hiring-documents` KEEPS EVERY GLOB IT HAD, so a
  // Spotlight file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "spotlight-sheet",
    title: "The Spotlight sheet — the rep's ranking sheet and its picker",
    scope: "The Spotlight sheet: its design and the fills it keeps, its Arabic mark, the month quick picks and which months it offers, and the box that hides every sales value.",
    globs: [
      "src/lib/spotlight/**",
      "src/components/spotlight/**",
      "app/**/spotlight/**",
      "tests/*spotlight*",
    ],
    keywords: ["spotlight sheet", "spotlight quick picks", "show the sales value"],
    tables: [],
  },
  // 🔴 SPLIT 2026-11-03, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: the Record Gaps rule took
  // `employees` to 4,094 bytes of pointer, over the 4,000-byte margin. Employee 360 is the clean cut: its
  // report rules are not read while working the master, a resignation or a hire. `employees` KEEPS EVERY
  // GLOB IT HAD, so these files load the PAIR and nothing that used to arrive stops arriving.
  {
    id: "employee-360",
    title: "Employee 360 — one person's report, its figures and who may open it",
    scope: "The Employee 360 list and report: who may open whom, the manager filter, the sections each role gets, and every figure on it, which comes from the source screen's own domain function.",
    globs: [
      "src/lib/employee-360/**",
      "src/components/employee-360/**",
      "app/**/employee-360/**",
      "tests/*employee-360*",
      // The Performance Record (6 Dec 2026) is one manager's paper built from the same source screens.
      "src/lib/performance-record/**",
      "src/components/performance-record/**",
      "app/**/performance-record/**",
      "tests/*performance-record*",
    ],
    keywords: ["employee 360", "e360", "360 report", "performance record"],
    tables: [],
  },
  {
    id: "employees",
    title: "Employees and the HR lifecycle",
    scope: "Employee master data, hiring into a seat, Employee 360, resignations and exits, retention, the HR command centre, HR seats and functions, test accounts.",
    globs: [
      "src/lib/{employees,employee-lifecycle,employee-360,hr,hr-reminders,hr-ops-reports,resignations,retention,retention-risk,lifecycle-risk,new-hire-mailbox}/**",
      "src/components/{employees,employee-360,hr,hr-reminders,hr-ops-reports,people,resignations,retention,new-hire-mailbox}/**",
      "app/**/{employees,employee-360,resignations,retention,people-management,hr-command-center,hr-reminders,hr-reports,hr-ops-reports,new-hire-mailboxes,test-accounts,account-activation}/**",
      "app/api/staff-photos/**",
      "tests/staff-photos-private*",
      "tests/*{employee,hr-,resignation,retention,lifecycle,hire,leaver,test-account}*",
      "supabase/migrations/*{employee,resignation,retention,lifecycle,hire,hr_team_reminders,hr_ops_reports}*",
    ],
    keywords: ["employee master", "employee 360", "resignation", "resignations", "leaver", "leavers", "new hire", "hire date", "last working date", "retention", "hr command", "test account", "موظف"],
    tables: ["employees", "employee_", "exit_record", "resignation", "retention", "app_auth_users"],
  },
  // 🔴 SPLIT 2026-11-13, FOR THE REASON `phoenix-crm-approvals` RECORDS: `employees` measured a 4,071-byte
  // pointer against the 4,000 margin the moment the hire hand-off ledger (REC-027) taught its rule. HIRING
  // A PERSON — the two doors (Add Employee and the offer joining form), the follow-up chain they share and
  // the ledger that retries it — is one family, so its rules move together. `employees` KEEPS EVERY GLOB
  // IT HAD, so a hiring file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "employees-hiring",
    title: "Employees — hiring a person: the two doors and the hand-off",
    scope: "HR's Add Employee and the candidate's offer joining form, the follow-up chain both run (offer link, candidate hired, login, CV, mailbox task, offer stamp, audit row), the hire hand-off ledger and its hourly retry.",
    globs: [
      "src/lib/employees/{hire-handoff,hire-handoff-reconciler,access-provisioning}.ts",
      "src/lib/offers/joining-form-service.ts",
      "app/api/employees/route.ts",
      "app/api/employees/hire-handoff/**",
      "app/api/cron/hire-handoff-reconcile/**",
      "app/api/public/offer-acceptance/**",
      "tests/{hire-handoff-steps,offer-joining-form,employee-access-provisioning}*",
    ],
    keywords: ["hire hand-off", "hire handoff", "add employee", "joining form", "new hire login", "hand-off ledger"],
    tables: ["hire_handoff_steps"],
  },
  // 🔴 SPLIT 2026-11-19, FOR THE REASON `phoenix-crm-approvals` RECORDS: `employees` measured a 4,048-byte
  // pointer against the 4,000 margin the moment the Employee Master's change-history panel taught its rule.
  // THE CHANGE HISTORY — the two append-only logs (the employee record's and the salary's), the views that
  // read them, and the panel that shows them — is one family, read while editing a log trigger, a log view
  // or the panel, so its rules move together. The rule that every write names the signed-in person stays
  // in `employees`: it binds every write, not only the logs. `employees` KEEPS EVERY GLOB IT HAD, so a
  // history file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "employees-history",
    title: "Employees — the change history: the two logs and the panel that reads them",
    scope: "The employee record's and the salary's append-only change logs, the views that name who changed what and how it arrived, and the Employee Master's Change History panel.",
    globs: [
      "src/lib/employees/change-history*.ts",
      "src/components/employees/employee-change-history-card.tsx",
      "app/api/employees/*/change-history/**",
      "tests/{employee-change-history,employee-and-deduction-history}*",
      "supabase/migrations/*change_log*",
    ],
    keywords: ["change history", "change log", "salary change log", "employee change log", "write channel", "who changed"],
    tables: ["employee_change_log", "employee_salary_change_log", "v_employee_change_log", "v_employee_salary_change_log"],
  },
  // 🔴 SPLIT 2026-11-13, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `employees` measured a
  // 3,984-byte pointer against the 4,000 margin `tests/module-memory.test.ts` holds, and the rule that
  // completing a resignation ends the employee first (REC-028) took it to 4,065. The resignation
  // workflow's own mechanics — the order Complete runs in, the date the seat falls vacant, the
  // clearance trigger that was stopped — are one family, read while editing the resignation code, so
  // their rules move together. Cancelling a resignation stays in `employees` beside the seat transfer it
  // routes to (the safe half stays where the broad glob is). `employees` KEEPS EVERY GLOB IT HAD, so a
  // resignation file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "resignations",
    title: "Resignations — completing an exit, the seat it frees, and the When People Leave page",
    scope: "The resignation workflow's own mechanics: the order Complete runs in and what a failed step leaves, the date a resigner's seat falls vacant, and the clearance checklist a resignation no longer opens. And who counts as a leaver on When People Leave (/retention/leaving).",
    globs: [
      "src/lib/resignations/**",
      "src/components/resignations/**",
      "app/**/resignations/**",
      "src/lib/retention/leaving*",
      "src/components/retention/leaving*",
      "app/**/retention/leaving/**",
      "tests/{*resignation*,when-people-leave*}",
      "supabase/migrations/*resignation*",
    ],
    keywords: ["when people leave", "turnover", "how many left", "how many people left", "complete the resignation", "resignation completed", "resignation workflow", "complete resignation", "vacate the seat", "resign_occupant", "clearance checklist"],
    tables: ["employee_resignations"],
  },
  // Trusted timestamps (owner, 14 Dec 2026, "Trusted timestamps (FreeTSA, DigiCert)"): an outside RFC 3161
  // authority seals an accepted offer and a recorded resignation. Its own module, so the offer and
  // resignation pointers stay under their margins and the rule loads with the code that stamps.
  {
    id: "trusted-timestamps",
    title: "Trusted timestamps — accepted offers and resignations sealed by FreeTSA or DigiCert",
    scope: "The RFC 3161 stamp on an accepted offer and a recorded resignation: what is hashed, the two authorities, where the token is kept and how anyone verifies it.",
    globs: [
      "src/lib/documents/**",
      "app/api/public/offer-acceptance/**",
      "app/api/employees/*/resign/**",
      "tests/*trusted-timestamp*",
      "supabase/migrations/*trusted_timestamp*",
    ],
    keywords: ["trusted timestamp", "freetsa", "digicert", "rfc 3161", "timestamp token", "openssl ts"],
    tables: ["document_trusted_timestamps"],
  },
  // AEGIS inside Phoenix (owner, 22 Dec 2026): its messages in the bell, and choosing an AEGIS password from here.
  {
    id: "aegis-in-phoenix",
    title: "AEGIS inside Phoenix — the quality system's messages and the way to an AEGIS password",
    scope: "What Phoenix does for AEGIS, the separate quality system: its messages in the bell and on the phone, telling its administrators when it is down, the page /aegis, the signed ticket a person chooses an AEGIS password with, the nightly staff list AEGIS reads, what a leaver still holds in AEGIS, and its audit and training days on the HR Calendar and on a leave request.",
    globs: [
      "src/lib/aegis/**",
      "app/aegis/**",
      "app/api/aegis/**",
      "app/api/integrations/aegis/**",
      "src/lib/employees/aegis-staff-feed.ts",
      "src/lib/employees/scim.ts",
      "app/api/scim/**",
      "tests/scim-*",
      "docs/scim.md",
      "src/lib/vacation/aegis-days.ts",
      "src/lib/hr-calendar/quality-days.ts",
      "src/components/approvals-hub/aegis-days-notice.tsx",
      "tests/aegis-*",
      "docs/aegis-*",
      "supabase/migrations/*aegis*",
    ],
    keywords: ["aegis", "aegis_link", "quality system", "AEGIS_URL", "AEGIS_MESSAGES_TOKEN", "AEGIS_ENTRY_PRIVATE_KEY"],
    tables: ["aegis_link"],
  },
  // Open Badges 3.0 (owner, 15 Dec 2026): the signed badges a field coaching and a training earn, their public
  // check page and the issuer key the owner sets himself.
  {
    id: "open-badges",
    title: "Open Badges — the signed badges a field coaching and a training earn",
    scope: "Open Badges 3.0 credentials: what earns one (a completed field coaching, an HR-recorded training pass, a signed PV training sheet), how it is signed (the owner's Ed25519 key), the public check page and the issuer profile.",
    globs: [
      "src/lib/badges/**",
      "app/badges/**",
      "app/api/public/badges/**",
      "app/api/employees/training-passes/**",
      "app/(admin)/admin/training-passes/**",
      "src/components/admin/training-passes/**",
      "scripts/issue-pv-training-badges*",
      "src/lib/pv-training/**",
      "app/employee-portals/pv-training-evidence/**",
      "tests/pv-training-evidence*",
      "supabase/migrations/*pv_training_evidence*",
      "src/components/badges/**",
      "tests/my-badges*",
      "tests/*open-badges*",
      "tests/training-badges*",
      "supabase/migrations/*open_badges*",
      "supabase/migrations/*training_passes*",
      "supabase/migrations/*project_badges*",
    ],
    keywords: ["open badge", "open badges", "badge check", "openbadgecredential", "verifiable credential", "OPEN_BADGES_SIGNING_KEY", "training passed", "training pass", "add to linkedin", "my badges"],
    tables: ["employee_open_badges", "employee_project_awards", "employee_training_passes"],
  },
  // The training of the first month (owner, 27 Dec 2026): a video that is really watched, its assessment, its certificate.
  {
    id: "training-courses",
    title: "Training courses — the video, the assessment and the certificate of the first month",
    scope: "My Training: the pharmacovigilance video in parts, what counts as watched, the assessment, the certificate, the reminders and who is told, and the record the QPPV and HR read.",
    globs: [
      "src/lib/training-courses/**",
      "src/components/training-courses/**",
      "src/lib/notifications/training-channel-guard.ts",
      "app/employee-portals/my-training/**",
      "app/api/training/**",
      "app/api/cron/training-reminders/**",
      "docs/training-courses.md",
      "tests/training-courses*",
      "supabase/migrations/*training_courses*",
    ],
    keywords: ["my training", "training course", "training video", "pv video", "pharmacovigilance video", "training reminder", "training assessment", "training quiz"],
    tables: ["training_enrolments", "training_part_progress", "training_watch_events", "training_questions", "training_quiz_attempts"],
  },
  // Fino (owner, 27 Dec 2026): the phoenix at the foot of the screen, who answers from each account's own data, free.
  {
    id: "fino",
    title: "Fino — the phoenix who answers from the person's own data",
    scope: "Fino at the foot of the screen: where he stands and how he is carried, what he says, the questions he answers and the gate of each, the morning news, the birthday, the stars, the four tables he keeps, and the page of what the reps ask him.",
    globs: [
      "src/lib/fino/**",
      "src/components/fino/**",
      "app/api/fino/**",
      "app/(admin)/admin/fino-questions/**",
      "src/components/admin/fino-questions-view.tsx",
      "src/components/admin/fino-rep-switches.tsx",
      "app/api/admin/fino-switch/**",
      "public/fino/**",
      "docs/fino.md",
      "tests/fino*",
      "supabase/migrations/*_fino*",
    ],
    keywords: ["fino", "فينو", "phoenix assistant", "assistant bird"],
    tables: ["fino_people", "fino_ratings", "fino_missed_questions", "fino_asked"],
  },
  {
    id: "probation",
    title: "Probation and employee milestones",
    scope: "Probation tracking, the Day 30/60/75 milestone emails, probation settings, milestone cards.",
    globs: [
      "src/lib/{probation,milestones}/**",
      "src/components/{probation,milestones}/**",
      "app/**/{probation,probation-settings,probation-tools,ceo-probation,milestones}/**",
      "tests/*{probation,milestone}*",
      "supabase/migrations/*{probation,milestone}*",
    ],
    keywords: ["probation", "milestone", "milestones", "day 30", "day 60", "day 75"],
    tables: ["probation", "milestone"],
  },
  {
    id: "time-off",
    title: "Vacations, attendance and calendars",
    scope: "Annual vacation requests and balances, attendance and fingerprints, excuses, Early Birds, the HR and team calendars, private calendars, the Field Absence Calendar.",
    globs: [
      "src/lib/{vacation,attendance,excuses,early-birds,hr-calendar,private-calendar,calendar}/**",
      "src/components/{vacation,attendance,early-birds,hr-calendar}/**",
      "app/**/{vacation-request,vacation-control,vacation-report,leave-management,finance-leave-management,attendance,fingerprint-analytics,excuses,early-birds,hr-calendar,company-calendar,team-calendar,private-calendar,private-calendars,private-calendar-disputes}/**",
      "local-attendance-agent/**",
      // The Field Absence Calendar (owner, 2026-10-18) — who the system did not see at all on a working
      // day. A calendar over this module's own records (vacation, fingerprints) plus the CRM and trips.
      "src/{lib,components}/field-absence/**",
      "app/**/field-absence/**",
      "tests/*{vacation,attendance,excuse,early-bird,calendar,leave}*",
      "supabase/migrations/*{vacation,attendance,excuse,leave,calendar}*",
    ],
    keywords: ["vacation", "vacations", "annual leave", "attendance", "fingerprint", "excuse", "excuses", "early birds", "calendar", "field absence", "اجازة", "إجازة", "حضور"],
    tables: ["vacation", "attendance", "excuse", "leave_", "calendar"],
  },
  // 🔴 SPLIT 2026-10-26, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `time-off` measured a
  // 4,132-byte pointer against the 4,000 margin `tests/module-memory.test.ts` holds, the moment the NSM
  // audit taught its one-name-per-person tile rule. The private calendar — its sources, its tile, its daily
  // timeline, its disputes and the weekly-review settlement — is one family, so its rules move together.
  // `time-off` KEEPS EVERY GLOB IT HAD, so a private-calendar file loads the PAIR and nothing that used to
  // arrive stops arriving.
  {
    id: "private-calendar",
    title: "Private calendar — its sources, tiles, timeline and disputes",
    scope: "What the private calendar shows for a day and from which source, the no-activity engine, the month tile and the daily timeline, the approved plan beside the record, calendar and weekly-review disputes, and the weekly gap notice.",
    globs: [
      "src/lib/private-calendar/**",
      "src/components/private-calendar/**",
      "app/**/{private-calendar,private-calendars,private-calendar-disputes}/**",
      "tests/*private-calendar*",
    ],
    keywords: ["private calendar", "no activity recorded", "day tile", "daily timeline", "calendar dispute", "weekly review", "gap notice"],
    tables: ["private_calendar"],
  },
  // 🔴 SPLIT 30 Nov 2026, THE SECOND TIME `time-off` HAS HIT THE POINTER MARGIN: it stood at 3,997 bytes of the
  // 4,000 `tests/module-memory.test.ts` holds, so the shared-read rule of "speed up the field KPIs card on the
  // portal home" could not land there. NATIONAL HOLIDAYS are the clean cut: the Google source, the admin's
  // confirmed dates, the T-3-day confirmation and the readers that share them (the call rate's working days,
  // the plans' holidays) are one family, read by every calendar, plan and KPI board, and none of it is a leave
  // request or a punch. `time-off` KEEPS EVERY GLOB IT HAD, so a holiday file loads the PAIR and nothing that
  // used to arrive stops arriving. The holiday-bridge deduction stays with payroll. Account: `docs/module-memory.md`, "Limits".
  {
    id: "national-holidays",
    title: "National holidays — the Google source, the confirmed dates and the readers that share them",
    scope: "Egypt's national holidays as every calendar, plan, attendance and KPI surface reads them: the Google calendar source and its cache, the company holidays, the System Admin's confirmed observed dates (attendance_holiday_overrides) and the T-3-day confirmation, the holiday calendar screen, and the call rate's and plans' holiday readers.",
    globs: [
      "src/lib/vacation/{national-holidays,holiday-override-store,holiday-confirmation,company-holidays,employee-holiday-list}.ts",
      "src/lib/attendance/holiday-overrides.ts",
      "src/lib/crm/call-rate-holidays.ts",
      "src/lib/phoenix-crm/server/plan-holidays.ts",
      "src/components/attendance/holiday-calendar-manager.tsx",
      "app/**/{holiday-calendar,national-holidays,holiday-confirmation}/**",
      "tests/{attendance-holiday-overrides,company-holidays,holiday-calendar-cold-read,holiday-calendar-outage-gates,holiday-substitute-day-off,national-holidays-observance-filter}*",
    ],
    keywords: ["national holiday", "national holidays", "public holiday", "holiday override", "observed date", "holiday calendar", "confirmed holidays"],
    tables: ["attendance_holiday_overrides"],
  },
  // 🔴 SPLIT 9 Dec 2026, THE THIRD TIME `time-off` HAS HIT THE POINTER MARGIN: the rule that a debt left at a
  // leave-period rollover comes off the Vacation Report's Balance took its pointer to 4,123 bytes against the
  // 4,000 `tests/module-memory.test.ts` holds. THE LEAVE BALANCE is the clean cut: how a person's annual balance
  // is worked out (recomputed, from the first hire date, across leave periods), the deduction days charged to it,
  // and what the Vacation Report's Balance column and the portal tile show — one family, none of it an approval
  // chain, a punch or a calendar. `time-off` KEEPS EVERY GLOB IT HAD, so a vacation file loads the PAIR and
  // nothing that used to arrive stops arriving. Account: `docs/module-memory.md`, "Limits".
  {
    id: "leave-balance",
    title: "Leave balance — how it is worked out, charged and shown on the Vacation Report",
    scope: "A person's annual leave balance: the leave periods, the debt and the up to three unused days carried across a rollover, continuous service for a re-hire, the deduction days charged to the balance from Deductions, and what the Vacation Report's Balance column and the portal's Annual leave left tile show.",
    globs: [
      "src/lib/vacation/{calculations,leave-years-ending,report-display,service,types}.ts",
      "src/lib/deductions/leave-balance*.ts",
      "src/components/vacation/vacation-report{,-kit}.tsx",
      "app/**/vacation-report/**",
      "tests/{deductions-leave-balance,vacation-balance-reserves-pending,continuous-service,leave-years-ending}*",
    ],
    keywords: ["leave balance", "annual balance", "vacation balance", "balance column", "carried debt", "leave period", "below zero", "annual leave left", "رصيد الاجازات", "رصيد الإجازات"],
    tables: ["attendance_annual_balance_charges"],
  },
  {
    id: "expenses",
    title: "Expenses and outstation trips",
    scope: "Expense claims and submissions, outstation trips and allowances, duplicate-claim holds, the expense dashboard.",
    globs: [
      "src/lib/outstation/**",
      "src/components/outstation/**",
      "src/components/employee-portal/personal-expense-workload-dashboard*.tsx",
      "app/**/{outstation,outstation-expenses,outstation-review,expenses,expense-dashboard,expense-submissions,submit-expense,team-expenses}/**",
      "tests/*{expense,outstation,per-diem,trip}*",
      "supabase/migrations/*{expense,outstation}*",
    ],
    keywords: ["expense", "expenses", "expense claim", "outstation", "per diem", "allowance", "trip", "trips", "مصاريف", "petrol", "fuel price", "per-km rate", "بنزين"],
    tables: ["expense", "outstation"],
  },
  // 🔴 SPLIT 2026-12-19, FOR THE FILE, NOT THE POINTER: `.claude/rules/expenses.md` measured 62,613 bytes,
  // over the ~40,000 characters at which Claude Code warns about one large memory file, though under the
  // 72,000 `MODULE_FILE_MAX_BYTES` cap. Two families move out, each with its own folders: the Expense
  // Approvals desk (how it loads, files, lists and shows a claim) and what an employee captures on a trip
  // (photos, the odometer, journey stops). By the rule that a split moves the SAFE half, every rule that
  // decides an amount, a trip's standing or a decided claim stays in `expenses`, and `expenses` KEEPS EVERY
  // GLOB IT HAD, so a desk or capture file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "expenses-approvals",
    title: "Expenses — the Expense Approvals desk",
    scope: "The decision desk a reviewer works through: what it loads and files as Ready or Your call, its filters, lanes and rows, the press and its undo, what each card shows, the day map, the case PDF and the amounts set beside a claim.",
    globs: [
      "src/lib/outstation/approvals/**",
      "src/lib/outstation/expense-approval-*.ts",
      "src/components/outstation/approvals-desk/**",
      "app/**/expense-approvals/**",
      "app/api/admin/outstation/approvals/**",
      "tests/{expense-desk,expense-approval,outstation-expense-approval}*",
    ],
    keywords: ["expense approvals", "expense approval", "approvals desk", "expense desk", "decision desk"],
    tables: [],
  },
  {
    id: "expenses-capture",
    title: "Expenses — a trip's photos, odometer and journey stops",
    scope: "What an employee captures on a trip and when it is refused: the departure and arrival photos and who is waived from them, a blank photo, the odometer read from its photos, the refusal counted on the phone, a double-visit confirmation's location, and the journey stops HR or an administrator add and a test account rehearses.",
    globs: [
      "src/lib/outstation/{journey-stop-location,journey-stop-rules,admin-stop-notice,blank-frame,blank-frame-server,photo-frame,evidence-photo-inspection,evidence-waiver,departure-evidence,departure-location-refusals,departure-photo-location,capture-timeliness,captured-location,captured-coordinates,odometer-refusal-memory,odometer-scan,odometer-scan-rules,car-evidence,car-evidence-storage,dm-confirm-location,location-only-evidence}.ts",
      "src/components/outstation/{journey-move-on,journey-stop-card,journey-stop-rehearsal,departure-photo-card,departure-location-card,dm-visit-confirm-card,trip-evidence-photos}.tsx",
      "src/components/outstation/measure-blank-frame.ts",
      "app/api/outstation/**/{departure-photo,journey-stop}/**",
      "app/api/admin/outstation/**/journey-stop/**",
      "app/api/outstation/{rehearse-journey-stop,dm-visit-confirmations,capture-location}/**",
      "tests/outstation-{departure,journey,blank,arrival,capture,car-evidence,admin-missed-stop,evidence-waiver,location-only}*",
      "tests/expense-capture-checks*",
    ],
    keywords: ["journey stop", "departure photo", "arrival photo", "odometer", "blank photo", "photo waiver"],
    tables: [],
  },
  // 🔴 SPLIT AGAIN 2026-12-19: `.claude/rules/expenses.md` had grown back to 37,144 bytes against the 40,000
  // `MODULE_FILE_MAX_BYTES` cap. A third family with its own files moves out: the Submit Expense page's step form,
  // the portal dashboard's number format, the heatmap's hexagons and the test account's dry run. Every rule that
  // decides an amount, a trip's standing, a hold or a decided claim stays in `expenses`, which KEEPS EVERY GLOB.
  {
    id: "expenses-screens",
    title: "Expenses — the Submit Expense page, the dashboard, the heatmap and the test account",
    scope: "How the Submit Expense page reads as one step form with My claims under it, the portal expense dashboard's en-US numbers and hydration, the heatmap's dots and hexagons, and a test account's claim that runs every check and saves nothing.",
    globs: [
      "app/**/submit-expense/**",
      "src/lib/outstation/{submit-expense-steps,expense-hexagons}.ts",
      "src/components/outstation/{expense-heatmap-layer,outstation-pending-actions,submit-expense-my-claims}.tsx",
      "src/components/employee-portal/personal-expense-workload-dashboard*.tsx",
      "tests/{outstation-submit-expense-steps,expense-dashboard-hydration,test-account-expense-dry-run,h3-hexagons}*",
    ],
    keywords: ["submit expense page", "expense step form", "expense heatmap", "hexagons", "expense dry run"],
    tables: [],
  },
  {
    id: "org",
    title: "Organogram, territory and geography",
    scope: "The organogram and AU seat model, lines, regions and areas, territory management, field workforce compliance, Egypt place vocabulary and geocoding.",
    globs: [
      "src/lib/{org,workforce,field-workforce-compliance,territory-management,geo,geocoding,google-maps,maps,egypt-live}/**",
      "src/components/{organogram,field-workforce-compliance,territory-management,egypt-live}/**",
      "app/**/{organogram,territory-management,field-workforce-compliance,scope-visibility,egypt-live}/**",
      "tests/*{organogram,org-,seat,territory,geo,region,area-,egypt-live}*",
      "supabase/migrations/*{org,seat,territory,area,region}*",
    ],
    keywords: ["organogram", "org chart", "seat", "seats", "vacant seat", "territory", "region", "governorate", "geocoding", "line manager", "egypt live"],
    tables: ["au.", "seat", "areas", "regions", "lines", "teams", "territor"],
  },
  {
    id: "portal",
    title: "Employee portal, dashboards and command centres",
    scope: "The employee portal shell and landing pages, the admin shell and sidebar, action centre, Needs You, CEO/SFE/HR command centres, company activity report, support requests.",
    globs: [
      "src/lib/{employee-portal,navigation,overview,dashboard,action-center,needs-you,ceo,company-activity-report,support-requests,workspace,reports,activity}/**",
      "src/components/{employee-portal,layout,action-center,company-activity-report,workspace,reports,activity,analytics}/**",
      "src/config/system-navigation.ts",
      "app/employee-portals/*",
      "app/**/{overview,action-center,needs-you,ceo-command-center,sfe-command-center,company-activity-report,support-requests,contact-hr-support,sidebar-layout,workspace,reports,analytics,profile,actions}/**",
      "tests/*{portal,sidebar,navigation,landing,overview,command-center,needs-you,action-center}*",
    ],
    keywords: ["employee portal", "portal", "sidebar", "landing page", "command center", "command centre", "needs you", "action center"],
    tables: ["portal", "navigation", "support_request"],
  },
  // 🔴 SPLIT 2026-11-09, FOR THE REASON `phoenix-crm-approvals` RECORDS: `portal` measured a 4,165-byte pointer
  // against the 4,000 margin with the regional manager's "My Districts" rule. The five rules about a manager's
  // team boards move together; `portal` keeps every glob it had, so a dashboard file loads the PAIR.
  {
    id: "portal-manager-boards",
    title: "A manager's team boards on the portal home",
    scope: "The district, regional, national and CEO landing boards: the serving roster from the org tree, My Districts and its unranked managers, the NSM team calendar square, managers on leave, and the names the home snapshot prints.",
    globs: [
      "src/components/employee-portal/dashboards/**",
      "src/components/employee-portal/team-calendar-view.tsx",
      "src/lib/employee-portal/{home-snapshot,serving-roster,unranked-managers,team-calendar,team-calendar-cell,team-calendar-weeks,rsm-home-summary}.ts",
      "app/employee-portals/team-calendar/**",
      "tests/{portal-serving-roster,nsm-team-calendar,regional-team-reports,ceo-command-center,business-review-person-names,rsm-home-premium}*",
    ],
    keywords: ["my districts", "serving roster", "team roster", "team calendar", "regional manager", "district manager board", "managers on leave"],
    tables: ["phx_monthly_achievement"],
  },
  // 🔴 SPLIT 2026-12-18, FOR THE REASON `phoenix-crm-approvals` RECORDS: `portal` measured a 4,114-byte pointer
  // against the 4,000 margin with the "/admin reads only the platform sections it shows" rule. The rules about
  // what the Super Admin's and the CEO's overviews READ move here; `portal` keeps every glob it had.
  {
    id: "portal-executive-landings",
    title: "What the Super Admin's and the CEO's overviews read",
    scope: "The reads behind /admin (the System Administrator Overview) and the CEO command centre: the platform sections they ask for, the order of their two bands, and the expense map behind them.",
    globs: [
      "src/lib/ceo/command-center.ts",
      "src/lib/admin/system-overview.ts",
      "src/lib/platform/metrics.ts",
      "src/components/admin/ceo-phase-b.tsx",
      "app/(admin)/admin/page.tsx",
      "src/components/admin/system-admin-overview.tsx",
      "src/components/admin/command-center/**",
      "src/lib/admin/command-center-board.ts",
      "src/lib/admin/seat-wings.ts",
      "src/lib/outstation/destination-geocode.ts",
      "tests/admin-landing-slim-reads*",
    ],
    keywords: ["admin delay", "system administrator overview", "ceo overview", "platform metrics", "page timings"],
    tables: ["page_timings"],
  },
  // 🔴 SPLIT 2026-12-19, FOR THE REASON `phoenix-crm-approvals` RECORDS: `portal` measured a 4,109-byte pointer
  // against the 4,000 margin with the "the landing is one download for every role" rule. The rules about how fast
  // the landing opens move here; `portal` keeps every glob it had, so a landing file loads the PAIR.
  {
    id: "portal-landing-speed",
    title: "How fast the portal landing opens",
    scope: "How fast the portal landing opens on a weak signal: what it downloads, which cards stream after it, the client cards placed from landing-later.tsx, the Best order view fetched on press, the topbar panels and the pages a link prepares.",
    globs: [
      "src/components/employee-portal/landing-later.tsx",
      "src/components/employee-portal/rep-best-order*.tsx",
      "src/lib/employee-portal/frame-first.ts",
      "app/employee-portals/layout.tsx",
      "app/employee-portals/page.tsx",
      "src/components/employee-portal/portal-command-center.tsx",
      "tests/portal-landing-light-open*",
      "tests/portal-frame-waits*",
      "public/manifest.json",
      "public/shortcuts/**",
      "tests/home-screen-shortcuts*",
      "tests/manager-cards-waits*",
      "tests/support/round-trips.ts",
    ],
    keywords: ["home screen shortcut", "phoenix icon", "landing slow", "portal home slow", "speed up portal home", "today tab", "weak signal", "best order", "landing download", "topbar panels"],
    tables: [],
  },
  // 🔴 SPLIT 2026-11-18, FOR THE REASON `phoenix-crm-approvals` RECORDS: `portal` measured a 4,026-byte pointer
  // against the 4,000 margin with the "every interview is a daily record" rule. The Company Activity Report
  // rules live here; `portal` keeps every glob it had, so a report file loads the PAIR.
  {
    id: "company-activity-report",
    title: "The Company Activity Report and its export",
    scope: "The Company Activity Report: each employee's day reconciled from attendance, CRM visits, leave and interviews, its outcomes, the summary, the per-person day view and the Excel export.",
    globs: [
      "src/lib/company-activity-report/**",
      "src/components/company-activity-report/**",
      "app/**/company-activity-report/**",
      "tests/company-activity-report*",
    ],
    keywords: ["company activity report", "activity report", "no entry day", "daily detail"],
    tables: ["phoenix_crm_day_interviews"],
  },
  {
    id: "notifications",
    title: "Email, notifications and messaging",
    scope: "Outbound email and templates, the notification outbox and recipients, Telegram mirrors, distribution lists, the two composers (Sato and CEO), Sato mailboxes and mailbox offboarding, internal messages.",
    globs: [
      "src/lib/{email,email-templates,notifications,communication,internal-messages,distribution-lists,sato-email,ceo-email,personal-mailbox,mailbox-offboarding,conversations,whatsapp-videos}/**",
      "src/components/{notifications,conversations,mailbox-offboarding}/**",
      "src/emails/**",
      "app/**/{email-control-center,email-notifications,email-reply-composer,email-templates,notifications,notification-confidence,notification-recipients,distribution-lists,sato-email,ceo-email,mailbox-offboarding,messages,access-communication}/**",
      "tests/*{email,notification,telegram,outbox,mailbox,distribution-list,digest}*",
      "supabase/migrations/*{email,notification,outbox,mailbox}*",
    ],
    keywords: ["email", "emails", "notification", "notifications", "telegram", "outbox", "mailbox", "distribution list", "resend", "turbify", "email composer", "ceo email"],
    tables: ["notification", "email", "outbox", "mailbox"],
  },
  // 🔴 SPLIT 2026-11-03, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `notifications` measured a
  // 4,036-byte pointer against the 4,000 margin with its 31st rule. The six rules about the two composers
  // move together; `notifications` keeps every glob it had, so a composer file loads the PAIR.
  {
    id: "email-composers",
    title: "The two email composers — Sato and CEO",
    scope: "The Sato and CEO composer screens: one component with a variant, attachments, the CEO's signature, his assistant and mic, and the sanitizer that ends the body.",
    globs: [
      "src/lib/{sato-email,ceo-email}/**",
      "src/components/admin/{sato-email-composer,ceo-email-composer,email-body-editor}.tsx",
      "app/**/{sato-email,ceo-email}/**",
      "tests/{sato-email,ceo-email}*",
      "src/lib/email/email-reply-lists*.ts",
      "tests/email-reply-lists*",
    ],
    keywords: ["email composer", "sato composer", "ceo composer", "ceo email", "composer", "dictation", "closing line"],
    tables: ["ceo_email", "sato_email"],
  },
  // 🔴 SPLIT AGAIN 2026-11-19: `notifications` measured a 4,058-byte pointer against the 4,000 margin with
  // its 36th rule (a named recipient list is the whole audience). The twelve rules about the queues, the
  // stored notices and the deliveries move together. This module carries EXACTLY the globs `notifications`
  // has, and `notifications` keeps every one of them, so any file that loaded those rules before loads them
  // now; only the pointer is split.
  {
    id: "notifications-delivery",
    title: "Email, notifications and messaging — queues, stored notices and deliveries",
    scope: "How a notice is stored and delivered: the outbox and retry drains and the lease they run under, the stored notice and its event key, delivery status writes, notices after the reply, credential sealing, internal messages, and the home-page push and Telegram cards.",
    globs: [
      "src/lib/{email,email-templates,notifications,communication,internal-messages,distribution-lists,sato-email,ceo-email,personal-mailbox,mailbox-offboarding,conversations,whatsapp-videos}/**",
      "src/components/{notifications,conversations,mailbox-offboarding}/**",
      "src/emails/**",
      "app/**/{email-control-center,email-notifications,email-reply-composer,email-templates,notifications,notification-confidence,notification-recipients,distribution-lists,sato-email,ceo-email,mailbox-offboarding,messages,access-communication}/**",
      "tests/*{email,notification,telegram,outbox,mailbox,distribution-list,digest}*",
      "supabase/migrations/*{email,notification,outbox,mailbox}*",
    ],
    keywords: ["notification", "notifications", "outbox", "drain", "notification_events", "notification_deliveries", "event_key", "stored notice", "afterResponse", "internal messages", "push", "telegram home card"],
    tables: ["notification", "outbox", "internal_message"],
  },
  // ── Phoenix Support is a SECOND Telegram bot, so it gets its own module (5 Dec 2026) ──
  //
  // The owner asked for "a separate Telegram channel rather than the notification channel". Its rules are
  // the opposite of the notification bot's in the ways that matter — it answers people, it must work out
  // who is writing, and it may never guess — so they load only with its own files, and with the one
  // button in the rep's app that opens it.
  {
    id: "support-bot",
    title: "Phoenix Support (the employees' Telegram help desk)",
    scope: "The separate Telegram support bot: its webhook, who is writing (and the emailed code), the step-by-step validation helper, what it answers by itself, its guide pages and saved answers, hand-overs to the owner, his Telegram console, the digests and the stand-in, the Phoenix Support desk screen, the texts it sends, and the Get help button in the rep's app.",
    globs: [
      "src/lib/support-bot/**",
      "src/components/support-bot/**",
      "src/components/phoenix-crm/get-help.tsx",
      "src/components/employee-portal/phoenix-support-page.tsx",
      "app/**/{phoenix-support,phoenix-support-digest,phoenix-support-watch,support-bot,telegram-support}/**",
      "tests/support-bot*",
      "supabase/migrations/*phoenix_support_bot*",
    ],
    keywords: ["phoenix support", "support bot", "support-bot", "support_bot", "telegram support", "get help button", "help-link"],
    tables: ["support_bot"],
  },
  // 🔴 SPLIT 2026-12-06, FOR THE REASON `phoenix-crm-approvals` RECORDS: once Phase 2's rules joined the
  // three that landed on `main` the same day (All chats, the label call's room, the stuck-customers guide),
  // `support-bot` had 22 rules and its injected pointer measured 4,258 bytes against the 4,000-byte margin
  // `tests/module-memory.test.ts` holds. The OWNER'S DESK is the clean cut: the desk screen and its routes,
  // his Telegram console, the alerts, the reminders and the stand-in are read while editing the desk, not
  // the conversation with an employee. `support-bot` KEEPS EVERY GLOB IT HAD, so a desk file loads the PAIR
  // and nothing that used to arrive stops arriving. 🔴 `src/lib/support-bot/desk.ts` is NOT in this module:
  // despite its name it is the conversation with the EMPLOYEE, and its rules stay in `support-bot`.
  {
    id: "support-bot-owner-desk",
    title: "Phoenix Support — the owner's desk (screen, Telegram console, alerts, reminders, stand-in)",
    scope: "The owner's side of Phoenix Support: the Phoenix Support screen and every route behind it, who may open it (the Super Admin, and the stand-in while he is away), All chats, replying and saved answers, his own Telegram chat with the bot, hand-over alerts, the two reminders a day and the night hours.",
    globs: [
      "src/lib/support-bot/{admin,all-chats,owner-admin,owner-store,console,digest,draft,handover}.ts",
      "src/components/support-bot/**",
      "app/**/{phoenix-support,phoenix-support-digest}/**",
      "app/api/admin/support-bot/**",
      "tests/support-bot-{routes,owner-desk,all-chats}*",
    ],
    keywords: ["phoenix support screen", "phoenix support desk", "support desk", "owner console", "support stand-in", "saved answers", "all chats tab", "support digest", "hand-over alert"],
    tables: [],
  },
  // PHASE 3 IS A THIRD MODULE (6 Dec 2026), for the reason the desk's split records: `support-bot` sits at
  // its pointer margin, and what the bot STARTS ITSELF (an outage notice, a reminder, a new joiner's page,
  // the weekly report, the cost meter) is read while editing those files, not a conversation or the desk.
  // `support-bot` keeps every glob it had, so one of these files loads both.
  {
    id: "support-bot-reaching-out",
    title: "Phoenix Support — what the bot starts itself (outage notice, reminders, new-joiner pages, weekly report, AI cost)",
    scope: "Phase 3 of Phoenix Support: the outage notice the owner sends on one tap, the reminder for a returned request, the three pages for a new joiner, the weekly report, the AI cost meter and its off-switch, the Report tab and the watch job behind all of it.",
    globs: [
      "src/lib/support-bot/{outage,outreach,outreach-store,report,report-admin,cost,watch,guides-joiner,resend,resend-store,resend-outreach,announcement,announcement-live}.ts",
      "src/components/support-bot/support-bot-report.tsx",
      "app/api/cron/phoenix-support-watch/**",
      "app/api/admin/support-bot/report/**",
      "tests/support-bot-{outreach,resend,announcement}*",
      "supabase/migrations/*phoenix_support_bot_phase_3*",
      "supabase/migrations/*support_bot_resend_lost_reply*",
      "supabase/migrations/*support_bot_resend_own_messages*",
    ],
    keywords: ["outage notice", "support outage", "support watch", "phoenix-support-watch", "support announcement", "phoenix support announcement", "weekly support report", "support cost meter", "ai off-switch", "new joiner guide", "returned request reminder"],
    tables: [],
  },
  // PHASE 4 IS A FOURTH MODULE (6 Dec 2026), for the same reason: `support-bot` sits at its pointer margin, and
  // a correction to a person's own record and a Claude session started from a ticket are read while editing
  // these files, not the employee's conversation. `support-bot` keeps every glob it had.
  {
    id: "support-bot-fixes",
    title: "Phoenix Support — Claude fixes (a person's own mobile number and home address, and Claude sessions from a ticket)",
    scope: "Phase 4 of Phoenix Support: a correction a person asks the bot for on their OWN mobile number or home address, shown to the Super Admin old beside new with Approve, Do not approve and Undo for 24 hours; and \"Ask Claude to look into it\", which starts a Claude Code session that may open a draft pull request.",
    globs: [
      "src/lib/support-bot/{fix-rules,fix-store,fixes,fix-session,fixes-admin}.ts",
      "src/lib/ai/claude-code-routine.ts",
      "src/components/support-bot/support-bot-fixes.tsx",
      "app/api/admin/support-bot/fixes/**",
      "tests/support-bot-fixes*",
      "supabase/migrations/*phoenix_support_bot_phase_4*",
    ],
    keywords: ["support correction", "correct my mobile number", "home address correction", "support fix", "ask claude to look", "claude session", "claude code routine", "fix sessions"],
    tables: [],
  },
  // ── Phoenix Support's assistant (owner, 9 Dec 2026) is its own module ──
  //
  // Its rule pushed `support-bot`'s pointer to 4,075 bytes, over the 4,000 margin, so it was SPLIT here as the
  // owner desk, reaching out and Claude fixes were before. `support-bot` keeps every glob it had, so desk.ts loads both.
  {
    id: "support-bot-assistant",
    title: "Phoenix Support — the assistant (Claude walks a rep through a validation, and answers a manager about the closing)",
    scope: "The conversation Claude writes inside Phoenix Support: a validation walk step by step with links from the rep's own List, and a manager's question about his own published closing; what it is handed, the checks before a reply is sent, and how it hands over.",
    globs: [
      "src/lib/support-bot/assistant*.ts",
      "tests/support-bot-assistant*",
      "supabase/migrations/*support_bot_ai_usage_assistant_purpose*",
    ],
    keywords: ["support assistant", "step by step validation", "click by click", "closing question", "data analysis for my closing", "cannot validate dr"],
    tables: [],
  },
  // ── The Turbify console is ONE console driven by TWO robots, so it gets its own module ──
  //
  // Found 2026-10-02: `src/lib/turbify/**` was claimed by NO module, so the four files holding the
  // console's confirmed wordings and its row-resolution refusal loaded nothing. Worse, the robots
  // that drive it sat in different modules — the joiner (`new-hire-mailbox`) under `employees`, the
  // leaver (`mailbox-offboarding`) under `notifications` — so a session working one side could not
  // see a console rule learned on the other, and the rules had been filed on the joiner's side.
  //
  // 🔴 This module ADDS to those two rather than taking the directories from them: a session on
  // either robot loads its own module AND this one. The shared danger is the CONSOLE (288 rows share
  // one `aria-label="Reset password"`, so a first-match click resets the WRONG employee's mailbox),
  // and that danger is identical whoever is driving.
  {
    id: "turbify",
    title: "Turbify mailbox console — the shared browser driver",
    scope: "The Turbify admin console both mailbox robots drive: its confirmed on-screen wordings, row resolution and refusals, click delivery, and the two robots themselves (new-hire adoption and leaver offboarding). Email delivery and templates stay in `notifications`; the HR lifecycle around a joiner or leaver stays in `employees`.",
    globs: [
      "src/lib/turbify/**",
      "src/lib/{new-hire-mailbox,mailbox-offboarding}/**",
      "tests/*{turbify,mailbox}*",
      "app/**/mailbox-offboarding/**",
    ],
    keywords: ["turbify", "mailbox console", "app password", "app passwords", "new hire mailbox", "mailbox offboarding", "two-step"],
    tables: ["mailbox_offboarding", "new_hire_mailbox", "personal_mailbox"],
  },
  // ── Split out of `turbify` on 2026-10-04, which had reached 4,142 of the 4,000-byte margin ──
  //
  // 🔴 THE BROAD GLOBS STAY ON `turbify`, so this is an ADDITION and never a replacement: a session
  // in `src/lib/new-hire-mailbox/**` loads the console's golden rules AND these. Splitting the other
  // way round — narrowing `turbify` to `src/lib/turbify/**` — would have taken the substring-identity
  // rule and the click-delivery rule away from the robot that needs them most, which is precisely
  // the forgetting this module system exists to end.
  //
  // The seam is CONSOLE versus PROVISIONING FLOW. `turbify` keeps what is true whoever is driving:
  // on-screen wordings, row resolution, click delivery, the two login pages, the redaction rules.
  // This holds the new-hire half's own sequence — a create lands PENDING, the invitation carries the
  // credential, the app password has one window, and what a run may report or record.
  {
    id: "turbify-provisioning",
    title: "Turbify provisioning — creating a mailbox, its invitation and its app password",
    scope: "The new-hire half of the Turbify robot: what a CREATE actually leaves behind, the invitation that carries the credential, adopting an existing mailbox by reset, the one window in which an app password can be minted, and what a run may report or record. The console's own wordings, row resolution and click delivery stay in `turbify`, which loads beside this.",
    globs: [
      "src/lib/new-hire-mailbox/**",
      "src/components/new-hire-mailbox/**",
      "app/api/new-hire-mailboxes/**",
      "app/api/cron/mailbox-robots/**",
      "tests/new-hire-mailbox-*",
      "tests/mailbox-robot-service.test.ts",
    ],
    keywords: ["new hire mailbox", "invite inbox", "invitation", "temp password", "one-time password", "pending mailbox", "provisioning"],
    tables: ["new_hire_mailbox"],
  },
  {
    id: "coaching",
    title: "Coaching, training and visual aids",
    scope: "Field coaching and coaching analytics, the training manager, visual aids.",
    globs: [
      "src/lib/{coaching,visual-aids}/**",
      "src/components/{coaching,visual-aids}/**",
      "app/**/{coaching,coaching-analytics,coaching-skills-survey,field-coaching,my-coaching-reports,rep-development,training-manager,visual-aids}/**",
      "tests/*{coaching,visual-aid,training,rep-development}*",
      "supabase/migrations/*{coaching,visual_aid,training,rep_development}*",
    ],
    keywords: ["coaching", "visual aid", "visual aids", "training manager"],
    tables: ["coaching", "visual_aid", "training"],
  },
  {
    id: "report-it",
    title: "Report It (pharmacovigilance — patient data)",
    scope: "Adverse-event reports (patient data, not HR), the pharmacovigilance desk and its export.",
    globs: [
      "src/lib/report-it/**",
      "src/components/report-it/**",
      "app/**/{report-it,pharmacovigilance,visit-side-effects}/**",
      "tests/*report-it*",
    ],
    keywords: ["report it", "report-it", "pharmacovigilance", "adverse event", "adr", "side effect in a comment", "side effects in visit comments", "taste complaint"],
    tables: ["report_it"],
  },
  {
    id: "approvals",
    title: "Approvals and workflow",
    scope: "Approval chains, the approvals hub, the workflow registry and workflow control.",
    globs: [
      "src/lib/{approvals-hub,workflow-control,workflow-registry,approvals,approval-charts}/**",
      "src/components/{approvals-hub,workflow-control,approval-charts}/**",
      "app/**/{approvals,approvals-hub,workflow-control,workflow-registry}/**",
      "app/api/cron/approval-whatsapp-reminders/**",
      "scripts/approvals/**",
      "tests/*{approval,workflow}*",
      "supabase/migrations/*{approval,workflow}*",
    ],
    keywords: ["approval chain", "approvals hub", "workflow registry", "approver", "approval flow"],
    tables: ["approval", "workflow"],
  },
  {
    id: "devices",
    title: "Devices and tablet management (Headwind MDM)",
    scope: "The device register, Headwind MDM, the company tablets as managed devices.",
    globs: [
      "src/lib/devices/**",
      "src/components/devices/**",
      "app/**/devices/**",
      "tests/*{device,headwind,manageengine,mdm}*",
      "docker-compose.headwind.yml",
    ],
    keywords: ["headwind", "mdm", "device register", "tablet", "tablets"],
    tables: ["device"],
  },
  // 🔴 SPLIT 2026-11-26, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `devices` reached 25
  // rules and its injected pointer measured 3,987 bytes against the 4,000-byte margin
  // `tests/module-memory.test.ts` holds — thirteen bytes — the moment the rule that an installed APK is
  // not an app that has run was written. WHERE A TABLET IS is the clean cut: the position agent, the
  // trail Phoenix reads and the honesty rules for showing a fix are one family, and none of them is
  // read while linking an app to a configuration or resetting a screen lock. `devices` KEEPS EVERY GLOB
  // IT HAD, so `src/lib/devices/positions/start.ts` loads the PAIR and nothing that used to arrive
  // stops arriving. The file itself was at 29 KB of its 72,000-byte cap — two different limits, and the
  // one that bit is the small one.
  {
    id: "devices-positions",
    title: "Devices — the tablets' own position agent and the location trail",
    scope: "Phoenix Position on a rep tablet: how it reaches the tablet and what starts it, its two token doors, the person who says whose install it is, and the trail Phoenix reads back — with the rules for never saying more than the tablet said.",
    globs: [
      "src/lib/devices/positions/**",
      "src/lib/devices/headwind/locations.ts",
      "app/api/devices/positions/**",
      "tests/tablet-position-agent.test.ts",
      "supabase/migrations/*tablet_position*",
    ],
    keywords: ["phoenix position", "position agent", "tablet location", "tablet positions", "location history", "runafterinstall"],
    tables: ["device_position_agents", "device_positions", "phoenix_device_locations"],
  },
  {
    id: "platform",
    title: "Platform — auth, security, cron, data access and shared UI",
    scope: "Login and sessions, access control and roles, security, cron jobs and background work, observability and errors, share links, imports and uploads, AI assist, shared UI primitives and styles.",
    globs: [
      "src/lib/{auth,security,platform,cron-control,background-jobs,observability,error-monitor,system-audit,share-links,share,http,imports,uploads,ai,validation,qr,operations,synthetic-journeys,admin,format,i18n,ui,utils}/**",
      "src/components/{auth,admin,ui,charts}/**",
      "src/styles/**",
      "app/api/{auth,cron,health,healthz,readyz,dev-auth,errors,webhooks,share,exports,imports,integrations,public}/**",
      "app/**/{access,admin-tools,cron-control,error-monitor,logs,monitoring,module-locks,system-audit,system-cleanup,system-issues,synthetic-journeys,data-backup,data-health,dev-preview,login,password-setup,share}/**",
      "proxy.ts",
      "instrumentation.ts",
      "tests/*{auth,access,role,permission,cron,security,login,session,share-link,error,system-audit,square-edge,fits-the-screen,form-design}*",
      "supabase/migrations/*system_audit*",
      "supabase/migrations/*{auth,role,permission,cron}*",
    ],
    keywords: ["login", "access control", "permission", "permissions", "role sweep", "cron", "cron job", "error monitor", "system audit", "share link", "dev-auth"],
    tables: ["auth.", "app_auth", "app_error", "system_audit_", "cron."],
  },
  // 🔴 SPLIT 2026-10-23, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `platform` reached 33
  // rules and its injected pointer measured 4,136 bytes against the 4,000-byte margin
  // `tests/module-memory.test.ts` holds, the moment the crash screenshot (#6358) and the block
  // screenshot (#6359) landed together. The System Audit board, its daily message, and the two
  // screenshots of what a person saw are one family — what went wrong for a person and how the Super
  // Admin sees it — so their rules moved VERBATIM. `platform` KEEPS EVERY GLOB IT HAD, so a System Audit
  // or error-monitor file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "platform-system-audit",
    title: "Platform — the System Audit board, its daily message and the error screenshots",
    scope: "The Super-Admin System Audit board and its ledger, the nightly sweep and its one daily message, where the board starts, and the two pictures of what a person saw — the crash screenshot and the block screenshot — who may see them and how long they are kept.",
    globs: [
      "src/lib/system-audit/**",
      "src/lib/error-monitor/{screen-capture,screen-capture-rules,screen-intake,user-error-screens,capture-screenshot,screenshot-intake,screenshot-ticket}.ts",
      "src/components/admin/system-audit/**",
      "app/**/system-audit/**",
      "app/api/errors/{screen,client/screenshot}/**",
      "scripts/system-audit-*",
      "tests/*{system-audit,user-error-screens,error-screenshot}*",
      "supabase/migrations/*{system_audit,user_error_screens,app_error_events_screenshot}*",
    ],
    keywords: ["system audit", "system-audit", "daily message", "error screenshot", "crash screenshot", "what the person saw", "what the employee saw", "blocked"],
    tables: ["system_audit_", "user_error_screens"],
  },
  // 🔴 SPLIT 2026-11-13, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `platform`'s injected
  // pointer measured 4,137 bytes against the 4,000-byte margin `tests/module-memory.test.ts` holds once
  // REC-058 added the cold-start and chosen-password rules. Passwords and access control — who may
  // sign in with what, and what the permission matrix gives each seat — are one family, so their rules
  // moved VERBATIM. `platform` KEEPS EVERY GLOB IT HAD, so an auth file loads the PAIR and nothing that
  // used to arrive stops arriving.
  {
    id: "platform-access",
    title: "Platform — passwords and access control",
    scope: "A password a person chooses and a reset code, the permission matrix and what it serves on a cold start, the per-seat page fences, the signed-out refusal, the retired seats, and the ChatGPT data connector that reads Phoenix as the owner or the CEO.",
    globs: [
      "src/lib/auth/{permissions,password-strength,leaked-password,change-password,password-setup,password-setup-no-script,password-setup-whatsapp,password-reset-code,temporary-password,seat-page-fences,seat-page-guard,signed-out-refusal}.ts",
      "app/api/auth/{change-password,password-reset,password-setup}/**",
      "tests/*{permission-matrix-cold-start,password-reset,password-setup,temporary-password,weak-password,leaked-password,seat-fence,signed-out}*",
      "src/lib/chatgpt-connector/**",
      "app/api/mcp/**",
      "app/api/connector/**",
      "app/connector/**",
      "tests/chatgpt-connector-*",
    ],
    keywords: ["chatgpt connector", "connector token", "password", "password reset", "reset code", "weak password", "leaked password", "permission matrix", "seat fence", "signed out", "retired seat"],
    tables: ["role_permission_overrides", "app_auth_users"],
  },
  // 🔴 SPLIT 2026-10-31, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `platform` had 31
  // rules and its injected pointer measured 3,909 bytes; the two session-pulse rules (one live login
  // check shared by requests that arrive together, and the held bare heartbeat) would have taken it to
  // 4,098 against the 4,000-byte margin `tests/module-memory.test.ts` holds. The login check, its
  // outage copy, the heartbeat and the audit rows a sign-in leaves are one family — how a signed-in
  // person stays signed in and what each check costs — so their four rules moved VERBATIM. `platform`
  // KEEPS EVERY GLOB IT HAD, so an auth file loads the PAIR and nothing that used to arrive stops arriving.
  {
    id: "platform-sessions",
    title: "Platform — the login check, the session copy, the heartbeat and the open tab's pulse",
    scope: "How a signed-in person stays signed in and what it costs: the phx_auth_session_bundle read and the one live read that requests arriving together share, the ten-minute outage copy, the session heartbeat and its outage answer, the session pulse an open tab sends, the audit rows a sign-in and a rejected session leave, and the staging-only test sign-in.",
    globs: [
      "src/lib/auth/{server,session,session-bundle-cache,session-heartbeat,session-lifecycle,session-token,app-sessions,client-session}.ts",
      // The credential check and the staging test sign-in's gate (2026-11-03): how a person SIGNS in,
      // routed here rather than to `platform`, whose pointer was at its margin.
      "src/lib/auth/{credentials,staging-test-sign-in}.ts",
      "tests/staging-test-sign-in*",
      // The second sign-in step (2026-11-13): asked by the login route, so it loads with it.
      "src/lib/auth/{second-step,second-step-store,second-step-management,second-step-qr}.ts",
      "src/components/auth/{second-step-card,second-step-qr-code}.tsx",
      "app/api/auth/second-step/**",
      "tests/{second-sign-in-step,second-step-qr-code}*",
      // Adding a passkey asks a Super Admin's password (2026-11-14): the second step's rule binds it.
      "app/api/auth/biometric/register/**",
      "src/components/auth/biometric-devices-card.tsx",
      "tests/passkey-add-asks-password*",
      "src/lib/session-pulse-store.ts",
      "src/components/auth/session-security-guard.tsx",
      "app/api/auth/{pulse,heartbeat,login,logout}/**",
      "tests/*{session,pulse}*",
    ],
    keywords: ["session pulse", "session heartbeat", "login check", "session bundle", "phx_auth_session_bundle", "signed out", "second sign-in step", "authenticator", "recovery code", "trusted device"],
    tables: ["app_sessions", "app_auth_second_step", "app_auth_second_step_recovery_codes", "app_auth_trusted_devices"],
  },
  // 🔴 SPLIT 2026-11-13, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `platform` had 30
  // rules and its injected pointer measured 3,973 bytes; the rule that an AI address is written out in
  // the code (integration audit, ISS-041) took it to 4,046 against the 4,000-byte margin
  // `tests/module-memory.test.ts` holds. The one door every AI call goes through, the second provider
  // behind it, what a failed-over leg is called, which account the out-of-credit alarm names and where
  // an AI address may come from are one family — how Phoenix reaches an AI provider — so their five
  // rules moved VERBATIM. `platform` KEEPS EVERY GLOB IT HAD, so a file under `src/lib/ai/` loads the
  // PAIR and nothing that used to arrive stops arriving. `sales-imports` keeps `src/lib/sales/ai/**`
  // too: its own pointer measured 3,950 that day, so the address rule could not go there either.
  {
    id: "platform-ai",
    title: "Platform — the one door to an AI provider, the second provider and where an AI address comes from",
    scope: "How Phoenix reaches an AI provider: the one shared call every module uses, Anthropic as the second provider behind it, what a leg the next account covers is called, which account the out-of-credit alarm names, and the rule that a provider's address is written out in the code and never read from a variable.",
    globs: [
      "src/lib/ai/**",
      "src/lib/sales/ai/**",
      "tests/ai-{one-door,provider-failover,failure-visibility}*",
      "tests/sales-ai-failover*",
      // Every AI call's trace to Langfuse (14 Dec 2026): about the calls this module makes, so its rule lives
      // here — `platform-observability`'s pointer was at its margin when it landed.
      "src/lib/observability/langfuse-traces.ts",
      "tests/langfuse-traces*",
    ],
    keywords: ["ai provider", "one door", "langfuse", "createOpenAiResponseText", "runWithSalesAiFailover", "resolveAiProvider", "failed_over", "out of credit", "AI_BASE_URL"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-18, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `platform` reached 29
  // rules and its injected pointer measured 4,141 bytes against the 4,000-byte margin
  // `tests/module-memory.test.ts` holds, the moment the AI-providers rule landed. The cut is the
  // Design tokens section — nine rules about the shared look in code (the radius tokens, the one
  // wizard shell, the button, panel-header and depth tokens, the form-control guard), none of which is
  // read while editing a login, a cron or an error screen. They moved VERBATIM. `platform` KEEPS EVERY
  // GLOB IT HAD, so a file under `src/components/ui/` or `src/styles/` loads the PAIR and nothing that
  // used to arrive stops arriving. The file itself was at 79% of its 72,000-byte cap — two different
  // limits, and this was the small one.
  {
    id: "platform-design-tokens",
    title: "Platform — design tokens, the form kit and the square-edge look",
    scope: "The shared look in code: the `--phx-radius` tokens and the square-edge rule, the one wizard shell in `form-kit.tsx`, the approve, danger and WhatsApp button tokens, the dark panel header and depth tokens, and the guard that refuses a form control painting its own box.",
    globs: [
      "src/components/ui/{form-kit,form-tokens,brand-tokens,ask,switch,empty-picture}*",
      "src/lib/ui/empty-picture.ts",
      "src/components/auth/{premium-login-page,living-phoenix,hall-torches,hall-picture,auth-poster,password-setup-form,password-reset-request-page}.tsx",
      "src/components/auth/auth-poster.module.css",
      "src/lib/ui/{living-phoenix,hall-fire}*",
      "src/components/admin/admin-design-tokens.ts",
      "src/styles/**",
      "src/lib/theme/season*",
      "src/components/layout/season-provider.tsx",
      "tests/*{form-design,admin-shell-palette,in-page-questions,native-controls,stale-controls,empty-picture,living-phoenix,hall-torches,season-christmas}*",
    ],
    keywords: ["design token", "design tokens", "form-kit", "form-tokens", "brand-tokens", "square-edge", "wizard shell", "panel header band", "askConfirm", "askText", "window.confirm", "native controls", "stale button"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-23, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `platform` measured a
  // 4,013-byte pointer against the 4,000-byte margin `tests/module-memory.test.ts` holds, the moment the
  // audit-outbox rules landed. The cut is the OBSERVABILITY family — `app_error_events` and what a row carries,
  // the new-error Telegram, the crash screenshot, the System Audit board and its start point, the job re-fire policy,
  // and the audit trail's own persistence — none of which is read while editing a login, a permission or a
  // share link. They moved VERBATIM. `platform` KEEPS EVERY GLOB IT HAD, so an observability file loads the
  // PAIR and nothing that used to arrive stops arriving.
  {
    id: "platform-observability",
    title: "Platform — structured logging, the error log and the audit trail's own persistence",
    scope: "Structured logging and what an `app_error_events` row carries, the new-error Telegram, job failure and re-fire policy, and how the audit trail itself is persisted. The System Audit board and the error screenshots are `platform-system-audit`.",
    globs: [
      "src/lib/observability/**",
      "src/lib/error-monitor/**",
      "src/lib/admin/audit*.ts",
      "src/lib/http/api-errors.ts",
      "src/components/admin/audit-log-viewer*",
      "app/api/errors/client/route.ts",
      "app/api/telemetry/**",
      "app/**/{error-monitor,logs,monitoring}/**",
      "instrumentation.ts",
      "src/components/layout/page-timing-beacon.tsx",
      "src/lib/http/server-timing.ts",
      "src/lib/integrations/**",
      "src/components/admin/integrations/**",
      "app/**/admin/integrations/**",
      "tests/integrations-registry.test.ts",
      "tests/performance-phase-3.test.ts",
      "tests/*{error-monitor,structured-log,new-error-alert,audit-outbox,job-refire,heartbeat}*",
      "supabase/migrations/*{app_error,audit_log,heartbeat}*",
    ],
    keywords: ["error monitor", "app_error_events", "system audit", "new error alert", "structured log", "logError", "audit outbox", "audit_logs", "job failure", "integrations page", "integration registry"],
    tables: ["app_error", "audit_log"],
  },
  // Its own module from the start (14 Dec 2026): its rule would have taken `platform-observability` to a
  // 4,028-byte pointer against the 4,000-byte margin, and none of it is read while editing the error log.
  {
    id: "platform-offsite-copy",
    title: "Platform — the off-site copy of the evidence photos (Cloudflare R2)",
    scope: "The hourly copy of the evidence buckets from Supabase Storage into Cloudflare R2: the hand-signed R2 client, the copy job, its worker route and heartbeat, and the storage-listing function it reads.",
    globs: [
      "src/lib/offsite-copy/**",
      "app/api/cron/evidence-offsite-copy/**",
      "tests/evidence-offsite-copy*",
      "supabase/migrations/*offsite_copy*",
    ],
    keywords: ["cloudflare r2", "r2 bucket", "off-site copy", "offsite copy", "evidence photos backup", "evidence-offsite-copy"],
    tables: [],
  },
  // Its own module from the start (26 Dec 2026), for the reason above: `platform` and `platform-observability`
  // are both at their margin, and nothing there is read while editing this one watch.
  {
    id: "platform-lookalike-domains",
    title: "Platform — web addresses that look like satopharma.com",
    scope: "The weekly check that asks which web addresses spelled almost like satopharma.com are registered: the spellings, the name services it asks, the list it remembers and the one notice to the Super Admin, and the day satopharma.com itself runs out.",
    globs: [
      "src/lib/security/lookalike-*.ts",
      "src/lib/security/company-address.ts",
      "app/api/cron/lookalike-domains/**",
      "tests/lookalike-domains*",
      "supabase/migrations/*lookalike_domains*",
    ],
    keywords: ["lookalike", "lookalike domain", "lookalike address", "fake satopharma", "typosquat", "domain like satopharma", "domain expiry", "domain runs out", "renew satopharma"],
    tables: ["lookalike_domains"],
  },
  // Its own module from the start (15 Dec 2026): its rule took `platform-observability` to a 4,154-byte
  // pointer against the 4,000-byte margin, and it is read while editing the root layout, not the error log.
  {
    id: "platform-page-files",
    title: "Platform — the page files: how small they travel, and one that does not arrive (the retry, the previous release's files, the reload)",
    scope: "How a page's script and style files reach the browser: the Brotli copies the image makes and sends, and what happens when a file is lost on the way or replaced by a release — the early inline retry, the previous release's files each new release keeps, and the one guarded reload behind them.",
    globs: [
      "src/lib/error-monitor/page-file-retry.ts",
      "src/lib/utils/stale-deploy-recovery.ts",
      "tests/page-file-retry.test.ts",
      "infra/release-files/**",
      "tests/carry-release-files.test.ts",
      "tests/compressed-page-files.test.ts",
      "tests/*stale-deploy*",
    ],
    keywords: ["failed to load chunk", "chunkloaderror", "page file", "stale deploy", "stale-deploy", "release files", "release_files_carried", "brotli", "page_files_ready", "smaller page files"],
    tables: [],
  },
  // Its own module from the start (18 Dec 2026): its rule took `platform-observability` to a 4,104-byte
  // pointer against the 4,000-byte margin, and it is read while editing the page timer, not the error log.
  // `platform-observability` keeps every glob and rule it had. 🔴 2026-12-19: that module measured 30,167 bytes
  // against the 40,000 `MODULE_FILE_MAX_BYTES` cap, and its Server-Timing and browser-beacon rule moved HERE word
  // for word — it is the page timer's own rule — with `src/lib/http/server-timing.ts` added so it still loads there.
  {
    id: "platform-page-timings",
    title: "Platform — the page timer (how long each page took, from the browser)",
    scope: "The browser beacon that times each page load and each tap, what it may send, which page a reading is filed under, and the hourly page_timings rows the Slowest pages tab reads.",
    globs: [
      "src/components/layout/page-timing-beacon.tsx",
      "src/lib/http/server-timing.ts",
      "src/lib/observability/page-timing-*.ts",
      "app/api/telemetry/page-timing/**",
      "tests/page-timings.test.ts",
    ],
    keywords: ["page timer", "page timing", "page_timings", "first_data", "first data", "beacon", "slowest pages"],
    tables: ["page_timings"],
  },
  {
    id: "database",
    title: "Database, migrations and Supabase",
    scope: "Supabase projects, migrations, RLS, grants, functions and views, PostgREST behaviour.",
    globs: [
      "supabase/**",
      "src/lib/supabase/**",
      "scripts/*{migration,supabase,sql}*",
    ],
    keywords: ["migration", "migrations", "supabase", "rls", "postgrest", "apply_migration", "execute_sql"],
    tables: [],
  },
  // 🔴 SPLIT, 2026-12-15, FOR THE REASON `phoenix-crm-approvals` RECORDS: the index advisor and pgaudit rule
  // measured 4,065 bytes in `platform-observability`'s pointer and 4,070 in `database`'s, against the 4,000
  // margin `tests/module-memory.test.ts` holds. How fast the database is and what it records about itself —
  // the slow-query snapshot, the index advice, the pgaudit log — is one family with its own files, so it gets
  // its own module. `database` and `platform-observability` keep every glob they had.
  {
    id: "database-performance",
    title: "Database — slow queries, index advice and the pgaudit log",
    scope: "The nightly pg_stat_statements snapshot, the index advisor's capture and what may be built from it, and pgaudit's record of schema and permission changes.",
    globs: [
      "src/lib/observability/query-stats-snapshot.ts",
      "app/api/cron/db-health-snapshot/**",
      "scripts/index-advice.mjs",
      "scripts/lib/index-advice.mjs",
      "supabase/migrations/*{index_advice,pgaudit,saved_queries,auth_bundle}*",
      "tests/index-advice-and-pgaudit*",
      "tests/api-connections-keep-no-saved-queries*",
      "src/lib/phoenix-crm/server/manager-plan-writers.ts",
      "app/api/employees/*/photo/**",
      "tests/fewer-employees-reads*",
    ],
    keywords: ["index advisor", "index_advisor", "index advice", "hypopg", "pgaudit", "slow query", "slow queries", "pg_stat_statements", "prepared statement", "database memory", "database restart"],
    tables: ["pg_index_advice", "pg_stat_statements_snapshots"],
  },
  // 🔴 SPLIT, 2026-11-01, FOR THE REASON `phoenix-crm-approvals` RECORDS: `database` measured a 4,014-byte
  // pointer against the 4,000 margin `tests/module-memory.test.ts` holds, the moment the touch trail's
  // retirement reworded the retention line (15 bytes longer) on top of the three planner rules #6759 added
  // the same evening. Writing a migration, the routes that apply one when the MCP declines, the ledger and
  // the digest that answers a missing row, and the drift sweeps are ONE family — the life of a migration
  // file — so they move together. `database` KEEPS EVERY GLOB IT HAD, so a migration file loads the PAIR
  // and nothing that used to arrive stops arriving.
  {
    id: "database-migrations",
    title: "Database — migrations, their ledger and the routes that apply them",
    scope: "Writing a migration (its header and the -- SAFE: mark), the routes staging and production take when the MCP declines one and what each records, the schema_migrations ledger and the md5(prosrc) digest that answers a missing row, ACKNOWLEDGED_EXCEPTIONS, and the drift sweeps with their grace window.",
    globs: [
      "supabase/migrations/**",
      "scripts/{apply-sql-file,check-migrations}.mjs",
      "scripts/{apply-migrations-to-staging,check-migrations-applied}.ts",
      "scripts/lib/migration-inventory.ts",
      "tests/migration-*",
      "tests/migrations-*",
      "tests/staging-migration-applier.test.ts",
      "docs/migrations.md",
      "docs/schema-baseline.md",
      "scripts/schema-baseline.mjs",
      "scripts/lib/schema-baseline.mjs",
      "tests/schema-baseline.test.ts",
    ],
    keywords: ["migration ledger", "schema_migrations", "apply-sql-file", "acknowledged_exceptions", "acknowledged exception", "drift check", "ledger row", "declined", "-- safe:"],
    tables: ["schema_migrations"],
  },
  {
    id: "engineering",
    title: "Engineering — CI, tests, scripts and deploys",
    scope: "CI and the required checks, PRs and merges, the test runner and how tests prove things, repo scripts, Railway deploys and what is live, the self-hosted runner and preview box.",
    globs: [
      ".github/**",
      "scripts/*",
      "tests/run-tests.ts",
      "package.json",
      "Dockerfile",
      ".railway/**",
      "next.config.ts",
      "infra/**",
    ],
    keywords: ["ci", "github actions", "workflow run", "required check", "required checks", "railway", "deploy", "deployed", "test runner", "roll-up", "rollup"],
    tables: [],
  },
  // 🔴 SPLIT 2026-12-19, FOR THE FILE: `.claude/rules/engineering.md` measured 31,985 bytes against the 40,000
  // `MODULE_FILE_MAX_BYTES` cap. The family with its own files moves out: the CI MACHINE — which runner a job
  // lands on, PRs not building, the billed-minutes ledger, the two-process build, PR runs never saving a cache,
  // the tree-reuse shadow and the two retired-box rules. None of them changes what the required checks PROVE;
  // reading a verdict, the push guard, the contract gates and the scripts stay in `engineering`, which KEEPS
  // EVERY GLOB, so ci.yml loads the PAIR.
  {
    id: "engineering-ci-machine",
    title: "Engineering — the CI machine: runners, minutes, the build and caches",
    scope: "Which runner a CI job lands on, why a pull request never builds, the billed-minutes ledger and its daily budget alarm, the two-process build with its swap, PR runs that restore caches and never save one, the tree-reuse shadow that measures and never skips, and the retired CI box.",
    globs: [
      ".github/workflows/ci.yml",
      "scripts/{ci-tree-reuse,ci-build-risk,check-actions-cost,setup-self-hosted-runner}*",
      "tests/ci-{runner-switch,pr-skips-build-and-smoke,build-risk,cache-main-only,tree-reuse-dryrun}*",
    ],
    keywords: ["ci runner", "self-hosted runner", "billed minutes", "actions cost", "ci cache", "tree reuse", "two-process build"],
    tables: [],
  },
  // 🔴 NOTES SPLIT 2026-12-19 (owner: "split the engineering notes under 25k"): the `engineering` notes
  // file was 26,964 bytes, so its 15 notes about READING A PR'S CI VERDICT — a conflicted or closed PR, a stale
  // head, lagging check states, the checks a PR never runs, and remote-check's own exit codes — moved here
  // VERBATIM. No rule moved; `engineering` keeps every glob, and its verdict rules stay with it.
  {
    id: "engineering-ci-verdicts",
    title: "Engineering — reading a pull request's CI verdict",
    scope: "Whether a pull request's CI answer is real: a conflicted PR that runs nothing, a closed PR or an Auto-fix event naming a stale head, check states that lag, a run cancelled by a rebase, the checks a PR never runs, a PR graded on its merge with main, and remote-check's verdict lines and exit codes.",
    globs: [
      "scripts/{remote-check,remote-check-plan,check-required-checks}.mjs",
      "tests/remote-check*",
    ],
    keywords: ["remote-check", "no verdict", "stale head", "gh pr checks", "conflicted pr", "check state", "pr verdict"],
    tables: [],
  },
  // 🔴 NOTES SPLIT 2026-12-19 (owner: "split the sessions and engineering notes under 30k"): the
  // `engineering` notes file was 31,768 bytes, so its 13 notes about ROLL-UPS AND MERGING moved here.
  // No rule moved; `engineering` keeps every glob, and its roll-up rules stay with it.
  {
    id: "engineering-merges",
    title: "Engineering — roll-ups, merge approvals and the merge guards",
    scope: "Roll-ups and merging: what a roll-up absorbs, closes or ships stale, a roll-up overtaken by its members, a merge approval that names a PR already gone, held PRs as drafts, and the merge guards that misread a concurrent merge or fire on another repository's PR.",
    globs: [
      "scripts/{rollup-,merge-checks-verdict}*",
      "tests/rollup-*",
    ],
    keywords: ["roll-up", "rollup", "rollup-prs", "merge approval", "merge guard", "superseded"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-23, FOR THE REASON `phoenix-crm-approvals` ABOVE RECORDS: `engineering` reached
  // 72,540 bytes against its 72,000 cap the moment one more note was filed — and a module file at its
  // cap is SPLIT, never trimmed. The coherent half that stands alone is TESTING: what makes a test
  // prove something, what makes a green run mean nothing, and how the runner and its shards behave.
  // It is about whether a result is evidence; `engineering` keeps CI, PRs, merges and the scripts.
  // 🔴 `engineering` KEEPS EVERY GLOB IT HAD — `tests/run-tests.ts` included — and this module ADDS
  // its own, so a session editing the runner loads the PAIR and nothing that used to arrive stops.
  {
    id: "engineering-tests",
    title: "Engineering — tests, and what makes a result evidence",
    scope: "How a test proves something here: the runner and its shards, source-pinning and break tests, the seams, the environment a suite really runs in, and the many shapes of a green run that proves nothing.",
    globs: [
      // 🔴 NOT "tests/*.test.ts": almost every AGENTS.md rule names the test that pins it, so that
      // glob makes a rule true everywhere look like it belongs to this one module, and
      // tests/module-memory.test.ts fails the required validate job saying so. A session writing a
      // test reaches these rules through the runner it must register in, through tests/support, or
      // through the injector's keywords.
      "tests/support/**",
      "tests/run-tests.ts",
      "scripts/*test*",
    ],
    keywords: ["test", "tests", "suite", "assertion", "break test", "shard", "pinning", "green run", "regression test"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-09, FOR THE REASON THE TWO ABOVE WERE: `engineering`'s injected pointer measured
  // 4,103 bytes against the 4,000 margin `tests/module-memory.test.ts` holds, the moment one deploy
  // rule was added — and a module at its pointer limit is SPLIT, never trimmed. The Production-hooks
  // section (Railway, the deploy gate, what is actually serving, and the CLI's own traps) is the one
  // coherent half that can stand alone: it is about what REACHES production, not about what CI says.
  // 🔴 `engineering` KEEPS EVERY GLOB IT HAD — `Dockerfile`, `.railway/**` and `infra/**` included —
  // and this module ADDS its own, so a Dockerfile edit loads the PAIR and nothing that used to arrive
  // stops arriving.
  {
    id: "engineering-deploys",
    title: "Engineering — Railway deploys and what is actually serving",
    scope: "The Railway deploy and its CI gate, the build itself and where its base image comes from, what revision is live and how to prove it, deployment states, volumes and regions.",
    globs: [
      "Dockerfile",
      ".railway/**",
      "infra/**",
      "app/api/healthz/**",
      "app/api/readyz/**",
      ".claude/skills/ship/verify-shipped.mjs",
      "tests/verify-shipped-selftest.test.ts",
      // The ship skill's phase 7b: did the deploy bring a new error (the error table).
      "scripts/lib/post-deploy-errors.mjs",
      "tests/post-deploy-errors.test.ts",
      // 🔴 Added 2026-10-19 with the deploy NOTES moved here from `engineering` (it sat at 71,001 of its 72,000
      // bytes): a session editing a deploy or Railway script or workflow still gets them, as it did before.
      "scripts/*{railway,deploy}*",
      ".github/workflows/*{railway,deploy}*",
      "scripts/check-dockerfile.mjs",
      // The standby route for a GitHub Actions outage (7 Dec 2026): GitLab tests, this laptop uploads.
      "scripts/outage-standby.mjs",
      "scripts/lib/outage-standby-plan.mjs",
      "scripts/outage-standby-setup.ps1",
      ".gitlab-ci.yml",
      "tests/outage-standby.test.ts",
      "tests/dockerfile-parse-gate.test.ts",
      "tests/railway-deploy-config.test.ts",
      // The web/worker process roles decide which Railway service runs the background jobs.
      "instrumentation.ts",
      "src/lib/platform/process-role.ts",
    ],
    keywords: ["railway", "deploy", "deployed", "revision", "healthz", "readyz", "wait for ci", "deploy gate", "base image", "docker hub", "dockerfile", "volume", "region"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-27, FOR THE REASON `phoenix-crm-approvals` RECORDS: `engineering-deploys`'s injected
  // pointer measured 4,154 bytes against the 4,000 margin the moment the two-Railway-keys rule landed (the
  // CLI scripts had merged `RAILWAY_API_TOKEN || RAILWAY_TOKEN` into one value, so each key swap broke the
  // other job). The railway CLI's own traps, its two keys, and the source and trigger every service is wired
  // by are one family, read while running `railway` or editing a Railway script, never while reading a build
  // log or a revision. `engineering-deploys` KEEPS EVERY GLOB IT HAD, so a Railway script loads the PAIR and
  // nothing that used to arrive stops arriving.
  {
    id: "engineering-railway-cli",
    title: "Engineering — the railway CLI, its two keys, and each service's source and trigger",
    scope: "The railway CLI's own traps (variables, ssh, source connect, scale), the project key and the workspace key and which job needs which, and the git source and deployment trigger that wire each service to this repository.",
    globs: [
      ".railway/**",
      "scripts/*railway*",
      "scripts/lib/railway-cli-credentials.mjs",
      ".github/workflows/*railway*",
      ".github/workflows/secret-drift-check.yml",
      "tests/railway-*.test.ts",
    ],
    keywords: ["railway cli", "railway variables", "railway ssh", "railway service", "railway_token", "railway_api_token", "project key", "workspace key", "deployment trigger", "source connect"],
    tables: [],
  },
  // 🔴 SPLIT 2026-10-26, FOR THE REASON `engineering-deploys` ABOVE RECORDS: `engineering`'s injected
  // pointer measured 4,078 bytes against the 4,000 margin the moment the main-only cache rule landed beside
  // the tree-reuse shadow rule. The field day papers section (the nightly printer, its day-off reading,
  // the hand-written notes and the archive it keeps) is about one script folder and stands alone.
  // `engineering` KEEPS EVERY GLOB IT HAD; this module ADDS `scripts/field-day/**`, which no module
  // matched before, so the printer's rules now reach a session that opens the printer itself.
  {
    id: "engineering-field-day",
    title: "Engineering — the field day papers (scripts/field-day)",
    scope: "The nightly field day printer and its launcher, how a paper reads a day off, the hand-written notes keyed by day, and the archive a reprint keeps before replacing a paper that already went out.",
    globs: [
      "scripts/field-day/**",
      "xlsx/field-day-print.mjs",
      "tests/field-day-report.test.ts",
    ],
    keywords: ["field day", "field-day", "print-day", "nightly papers", "superseded paper"],
    tables: [],
  },
  // 🔴 SPLIT 2026-11-19: `engineering` reached 72,271 bytes against its 72,000 cap when the credentials
  // audit's two rules (secrets live in the main-only environment; every script database connection asks
  // for TLS) and tonight's notes landed. The secrets-and-environments section stands alone. `engineering`
  // KEEPS EVERY GLOB IT HAD; this module ADDS the workflows, the scripts and the two tests that pin it, so
  // its rules reach a session that edits a workflow or writes a script that opens a database connection.
  {
    id: "engineering-secrets",
    title: "Engineering — Actions secrets, their environments and encrypted database connections",
    scope: "Where the GitHub Actions secrets live (the main-only main-secrets environment and urgent-deploy), what stays repository-wide, how a secret is set or moved, and the TLS every script's own Postgres connection asks for.",
    globs: [
      ".github/workflows/**",
      "scripts/*",
      "tests/scripts/**",
      "tests/workflow-secrets-need-environment.test.ts",
      "tests/postgres-connections-use-tls.test.ts",
      "docs/security/secret-rotation.md",
      "scripts/secret-scan/**",
      "tests/secret-scan-baseline.test.ts",
      ".gitleaks-baseline",
      ".gitleaksignore",
      ".gitleaks.toml",
    ],
    keywords: ["main-secrets", "gh secret set", "repository-wide secret", "sslmode", "PGSSLMODE", "ssl enforcement", "gitleaks", "secret scan"],
    tables: [],
  },
  // ── `sessions` split in two on 2026-10-03, at 69% of the cap and growing fastest ──
  //
  // 135 notes in one file, and they are NOT one subject: half are git and worktree MECHANICS (what a
  // squash merge leaves behind, which worktree a command is really in, how a branch or a husk
  // misleads you), the other half are the HARNESS, the laptop and the memory system. The first half
  // is what a session needs while running git; the second is what it needs while editing a hook,
  // reading the index, or judging free RAM.
  //
  // 🔴 `sessions` KEEPS EVERY GLOB IT HAD, and `git-worktrees` adds its own — the same lopsided
  // shape as the sales split. `scripts/new-session*`, `repo-doctor*` and `sync-worktree-env*` are in
  // BOTH on purpose, and the risky keywords (worktree, branch, merge, primary checkout) are in both
  // keyword lists, so git work loads the pair and nothing that used to arrive stops arriving. Only
  // the reverse narrows: editing a hook or the memory tooling no longer drags in 70 git notes.
  {
    id: "git-worktrees",
    title: "Git, worktrees and the shared primary checkout",
    scope: "Git mechanics in this repo and the worktrees sessions run in: branches and what a squash merge leaves behind, merging and `gh pr merge`, pushes and refs, which checkout a command is really acting on, husks and retirement, and the ways a parallel session collides with yours. The harness, the laptop and the memory system are `sessions`.",
    globs: [
      "scripts/{new-session,sync-worktree-env,repo-doctor}*",
      "scripts/lib/{provision-worktree,env-file-links}.mjs",
      "docs/agents-worktree-and-machine-limits.md",
    ],
    keywords: ["worktree", "worktrees", "primary checkout", "squash merge", "squash-merged", "branch", "husk", "parallel session", "parallel sessions", "session lock", "git worktree", "rerere"],
    tables: [],
  },
  // 🔴 NOTES SPLIT 2026-12-19 (owner: "split the git-worktrees and database notes under 30k"). The
  // `git-worktrees` notes file was 35,283 bytes against the 40,000 notes cap, so the 31 notes about
  // RETIRING a worktree moved here. No rule moved: `git-worktrees` keeps every glob and all its rules,
  // and this module's globs are the retirement scripts, so a session retiring a worktree loads the PAIR.
  {
    id: "git-worktrees-retire",
    title: "Git worktrees — retiring a worktree, husks and deleting a branch",
    scope: "Retiring a worktree and what can go wrong: the gates that say a worktree is safe to remove and how each can lie, husks and the processes and junctions that hold them, removing the worktree you are running in, deregistered and phantom folders, and deleting a branch and where its tip is archived.",
    globs: [
      "scripts/new-session.mjs",
      "scripts/repo-doctor*",
    ],
    keywords: ["retire", "retire the worktree", "husk", "worktree remove", "delete its branch", "branch -D", "repo-doctor", "strip-idle"],
    tables: [],
  },
  {
    id: "sessions",
    title: "Sessions — the Claude Code harness, this laptop and the memory system",
    scope: "The harness and the machine: Claude Code hooks and settings, permissions and the classifier, prompt suggestions, effort and models, compaction, subagents and MCP, the browser pane and dev-auth, the laptop's RAM and dev servers, shell and tooling traps, and the memory index and module memory itself. Git and worktree mechanics are `git-worktrees`.",
    globs: [
      ".claude/hooks/**",
      ".claude/settings.json",
      "scripts/{new-session,repo-doctor,sync-worktree-env,sync-cloud-context,memory-index-budget,memory-index-reachability,dev-server}*",
      "scripts/cloud-mirror/**",
      "scripts/module-memory/**",
      "docs/{module-memory,memory-index-budget,agents-worktree-and-machine-limits,agents-session-traps}*",
    ],
    keywords: ["worktree", "worktrees", "primary checkout", "parallel session", "parallel sessions", "session lock", "memory index", "module memory", "dev server", "claude code", "laptop"],
    tables: [],
  },
  // 🔴 NOTES SPLIT 2026-12-19 (owner: "Cap module notes files at 40k too"). `sessions` held 173 notes in a
  // 61,761-byte notes file against the new 40,000 cap, so three coherent groups of NOTES moved to the three
  // children below. Each child has a short rules file of its own and no rule moved: every rule stays in
  // `sessions`, which KEEPS EVERY GLOB, so a session in its files still loads the parent and its rules.
  {
    id: "sessions-machine",
    title: "Sessions — the laptop, the spare laptop and Windows",
    scope: "The owner's laptop and the spare: RAM, the pagefile and freezes, disks, drives and backups, the battery, Wi-Fi, Windows scheduled tasks and PowerShell traps, and the spare laptop's own setup, screen, disks and bans.",
    globs: [
      "scripts/setup-spare-laptop-windows.ps1",
      "docs/agents-worktree-and-machine-limits.md",
    ],
    keywords: ["laptop", "spare laptop", "ram", "pagefile", "freeze", "commit limit", "scheduled task", "powershell", "disk", "battery", "wi-fi"],
    tables: [],
  },
  {
    id: "sessions-dev-servers",
    title: "Sessions — dev servers, the browser pane and dev-auth",
    scope: "Running and looking at the app locally: the dev server and its kills, webpack and Turbopack, the retired phx-live and phx-preview boxes, the browser pane and dev-auth, the owner's screen width, and proving a page or a 375px layout without a dev server.",
    globs: [
      "scripts/dev-server*",
      "app/api/dev-auth/**",
    ],
    keywords: ["dev server", "dev-auth", "browser pane", "turbopack", "phx-live", "phx-preview", "port 3000"],
    tables: [],
  },
  {
    id: "sessions-claude-app",
    title: "Sessions — the Claude desktop app, accounts, effort and usage",
    scope: "The Claude desktop app and its accounts: the sidebar and session stores, app updates and rollbacks, the two Max accounts and the relay, model, effort and the compaction window, subagent tiering, usage drain, and why replies get slow.",
    globs: [
      ".claude/settings.json",
    ],
    keywords: ["desktop app", "claude app", "effort", "usage", "account", "sidebar", "compaction", "ghost text"],
    tables: [],
  },
  // 🔴 NOTES SPLIT 2026-12-19, second pass (owner: "split the sessions and engineering notes under 30k"):
  // `sessions` was back at 32,420 bytes after the first split, so its 10 notes about the MEMORY SYSTEM
  // itself moved here. No rule moved; `sessions` keeps every glob, and these globs are a subset of its own.
  {
    id: "sessions-memory",
    title: "Sessions — the memory system: module memory, the index and the cloud mirror",
    scope: "The memory system itself: module memory's build, the strict check and the health list, its sizes (soft, split, max) and the 1,200-byte bullet limit, the upkeep that splits a module into continuations, the inbox of unfiled notes, the memory index floor, reachability, the cloud mirror and its refresh, and how to sweep the store for stale claims.",
    globs: [
      "scripts/module-memory/**",
      "scripts/cloud-mirror/**",
      "scripts/{sync-cloud-context,memory-index-budget,memory-index-reachability}*",
      "docs/{module-memory,memory-index-budget}*",
    ],
    keywords: ["module memory", "memory index", "cloud mirror", "memory mirror", "reachability", "orphan notes", "stale citation", "memory upkeep", "memory health"],
    tables: [],
  },
  // 🔴 NOTES SPLIT 2026-12-19, third pass (owner: "Split sessions notes", the notes file at 26,488 bytes against a
  // 25k aim): its 11 notes about PARALLEL SESSIONS SHARING ONE CHECKOUT — two sessions fixing one bug, a peer's
  // merge read as a refusal, a script writing the shared primary, a concurrent install — moved here VERBATIM.
  // No rule moved; `sessions` keeps every glob.
  {
    id: "sessions-parallel",
    title: "Sessions — parallel sessions sharing one checkout",
    scope: "Several sessions at once: two sessions fixing the same bug or PR, a peer's merge that reads as a refusal, a script that writes the shared primary checkout, a concurrent install that makes node_modules look broken, the session lock, and the owner's model of one local session with cloud sessions beside it.",
    globs: [
      ".claude/hooks/{primary-write-guard,session-lock}.mjs",
    ],
    keywords: ["parallel session", "parallel sessions", "two sessions", "peer session", "session lock", "shared checkout", "swarm"],
    tables: [],
  },
];

/**
 * CONTINUATION MODULES — written by the memory fold, never by hand (owner, 2026-12-21: "Auto-Split:
 * split big files automatically in an independent process").
 *
 * When a module's rules or notes pass the SPLIT size below, the fold (scripts/module-memory/maintain.mjs)
 * moves its LAST rules — word for word — or its overflow notes into `<id>-continued` (then
 * `-continued-2`, …) and records the pair here as `{ "<child>": "<parent>" }`. A continuation copies
 * its parent's globs, keywords and tables, so it loads on exactly the same files and words: nothing
 * that used to arrive stops arriving, and no session has to choose where a rule "belongs". It takes no
 * NEW note of its own (the fold's classifier skips it); only the fold moves notes into it.
 */
export const CONTINUATIONS_FILE = "scripts/module-memory/continuations.json";
const CONTINUED = /-continued(?:-\d+)?$/;

/** The parent a continuation id belongs to (the id itself when it is no continuation). */
export const rootOf = (id) => id.replace(CONTINUED, "");

function readContinuations() {
  try {
    const file = fileURLToPath(new URL("./continuations.json", import.meta.url));
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

/** The continuation modules, built from their parents. An entry naming no hand module is skipped (build.mjs --check names it). */
export function continuationModules(hand, pairs) {
  const byId = new Map(hand.map((m) => [m.id, m]));
  return Object.keys(pairs).sort().flatMap((child) => {
    const parent = byId.get(pairs[child]);
    if (!parent || byId.has(child)) return [];
    const n = /-continued-(\d+)$/.exec(child)?.[1];
    return [{
      id: child,
      title: `${parent.title} (continued${n ? `, part ${n}` : ""})`,
      scope: `More of \`${parent.id}\`: the rules and notes the memory fold moved here word for word when \`${parent.id}\` grew past its split size. Same files, same words — it always loads together with \`${parent.id}\`.`,
      globs: parent.globs,
      keywords: parent.keywords,
      tables: parent.tables,
      continues: parent.id,
    }];
  });
}

export const CONTINUATIONS = readContinuations();

/** @type {MemoryModule[]} */
export const MODULES = [...HAND_MODULES, ...continuationModules(HAND_MODULES, CONTINUATIONS)];

/** The ids written by hand, for a check that a continuation never shadows one. */
export const HAND_MODULE_IDS = HAND_MODULES.map((m) => m.id);

/** Notes that are true everywhere stay in the always-loaded MEMORY.md index. */
export const GLOBAL = "global";
/** Notes about retired platforms or frozen areas: listed in docs/module-memory/history.md, never loaded. */
export const HISTORY = "history";

export const MODULE_IDS = MODULES.map((m) => m.id);

/** Where each module's memory file lives, repo-relative. */
export const rulesFileOf = (id) => `.claude/rules/${id}.md`;

/**
 * Where the memory notes themselves are, as a reader is told it. 🔴 NEVER IN THIS REPOSITORY, WHICH IS PUBLIC
 * (owner, 24 Dec 2026: "Take the notes out"): the laptop holds them and a private repository backs them up.
 */
export const NOTES_HOME = "~/.claude/projects/F--Phoenix-Workforce-phoenix-workforce/memory";

/**
 * Where each module's generated memory-notes list lives, repo-relative. NO `paths:` frontmatter and
 * outside `.claude/rules/`, so Claude Code never auto-loads it: the rules file carries one pointer line
 * to it and a session opens it on demand (docs/module-memory.md, "The notes file").
 */
export const MODULE_NOTES_DIR = ".claude/module-notes";
export const notesFileOf = (id) => `${MODULE_NOTES_DIR}/${id}.md`;

/**
 * THREE SIZES FOR EVERY MODULE FILE, AND ONLY THE LAST ONE EVER STOPS A PR (owner, 2026-12-21:
 * "Soft Limit 40 KB … Extended Limit up to 100 KB, after confirming Claude's real limits … Auto-Split
 * in an independent process"; account: docs/module-memory.md, "Self-managing memory").
 *
 *   SOFT  40,000  watched: `build.mjs --check` prints it, `--health` lists it. Never a failure.
 *   SPLIT 80,000  the memory fold (three times a day) moves the newest rules or notes into a
 *                 continuation module until the file is back under SPLIT_TARGET.
 *   MAX  100,000  the one size the required check refuses: past it a file is closing on the limit
 *                 below, and that is real damage, not upkeep.
 *
 * 🔴 WHY 100,000 IS SAFE — CLAUDE CODE'S REAL LIMIT, READ FROM ITS OWN DOCS ON 2026-12-21
 * (code.claude.com/docs/en/memory, "Claude ignores the end of my subdirectory CLAUDE.md"): a path-scoped
 * rules file over the per-file limit reaches Claude CUT — only its start. That limit is 40,000 characters
 * with a 200K context window, and 150,000 on a 1M window for models after Opus/Sonnet 4.6. Every model
 * this laptop runs — Opus 5.5, Sonnet 5.5, Haiku 5.5 — has the native 1M window
 * (code.claude.com/docs/en/model-config, "Extended context"), and a byte is never fewer than a
 * character, so a file under 100,000 bytes is a third under the real cut. Until 2026-12-21 the cap was
 * 40,000 (19 Dec, "Cap module files at 40k"; 72,000 before), read from the 200K figure — which is why
 * one night needed 19 split requests. 🔴 A session forced to a 200K window (CLAUDE_CODE_DISABLE_1M_CONTEXT=1,
 * or an Opus/Sonnet 4.6 model without [1m]) would see only the first 40,000 characters of a bigger file:
 * none runs that way today, and turning that on is the moment to lower SPLIT again.
 * Older comments in this file that say "its 72,000-byte cap" or "the 40,000 cap" are dated history.
 */
export const MODULE_FILE_SOFT_BYTES = 40_000;
export const MODULE_FILE_SPLIT_BYTES = 80_000;
/** Where an auto-split leaves the file it split: room for a lot of rules before the next one. */
export const MODULE_FILE_SPLIT_TARGET = 60_000;
export const MODULE_FILE_MAX_BYTES = 100_000;

/**
 * The same three sizes for a module's notes file. A notes file is never auto-loaded — a session opens it
 * with Read, which returns up to 25,000 tokens a call and pages anything longer, so 100,000 bytes (about
 * 25,000 tokens of these notes) still reads in one call. Until 2026-12-21 the cap was 40,000 (19 Dec,
 * "Cap module notes files at 40k too"). The fold moves overflow notes to a continuation, by
 * assignments.json, exactly as it moves rules.
 */
export const NOTES_FILE_SOFT_BYTES = 40_000;
export const NOTES_FILE_SPLIT_BYTES = 80_000;
export const NOTES_FILE_SPLIT_TARGET = 60_000;
export const NOTES_FILE_MAX_BYTES = 100_000;

/** Claude Code's own per-file cut for a path-scoped rules file on a 1M-window model, in characters. Documentation only — never a gate. */
export const CLAUDE_CODE_RULES_FILE_CUT_CHARS = 150_000;

/**
 * Glob -> RegExp. Supports `**` (any depth, including none when followed by `/`), `*` (one
 * segment), `?` and `{a,b}`. Paths are repo-relative with forward slashes.
 */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        const slash = glob[i + 2] === "/";
        re += slash ? "(?:.*/)?" : ".*";
        i += slash ? 2 : 1;
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") re += "[^/]";
    else if (c === "{") re += "(?:";
    else if (c === "}") re += ")";
    else if (c === "," && re.lastIndexOf("(?:") > re.lastIndexOf(")")) re += "|";
    else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** Which modules own a repo-relative path. */
export function modulesForPath(relPath) {
  const p = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
  return MODULES.filter((m) => m.globs.some((g) => globToRegExp(g).test(p))).map((m) => m.id);
}

/** Whole-word, case-insensitive keyword test (Arabic-safe: falls back to substring). */
export function mentions(text, word) {
  const t = String(text || "").toLowerCase();
  const w = word.toLowerCase();
  if (/[^\x00-\x7f]/.test(w)) return t.includes(w);
  const esc = w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9_])${esc}($|[^a-z0-9_])`).test(t);
}
