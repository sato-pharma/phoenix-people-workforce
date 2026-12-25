---
paths:
  - "src/lib/sales/customer-count-loader.ts"
  - "supabase/migrations/*{closing,store_split,rollup,factory_price,exclude_codes,exec_customers,customer_sales}*"
  - "tests/{sos-rollup-refresh-batch-lock,sales-reads-price-each-pair-once,closing-functions-price-once,sales-reads-exclude-codes-once}*"
---

# Module memory — Sales — how the closing's database functions are written

**Scope:** The shapes every sales and closing database function keeps: the advisory lock before a per-batch rollup rebuild deletes, phx_factory_price hoisted into one period_price CTE, and p_exclude_codes tested against an ARRAY() built once.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### Moved out of `sales-closing` on 2026-12-19 (how the closing's database functions are written — the file split, see scripts/module-memory/modules.mjs)

- 🔴 **EVERY PER-BATCH ROLLUP REBUILD TAKES `pg_advisory_xact_lock(hashtext('<its own name>'), hashtext(p_batch_id::text))` BEFORE ITS FIRST DELETE** (`phx_refresh_sos_fact_rollup`, `_channel_rollup`, `_distributor_product_rollup`; live on production 2026-10-23). Without it two rebuilds of one batch each delete the committed rows and each insert a full set, and the batch counts twice, silently. A new rebuild function, or a redefinition of one of these, carries the line, and the rebuild keeps its 120s `statement_timeout`. Never a session lock or a try-lock. Pinned by `tests/sos-rollup-refresh-batch-lock.test.ts`.
- 🔴 **`phx_factory_price` IS NEVER MENTIONED IN A ROW-LEVEL EXPRESSION — RESOLVE IT ONCE PER DISTINCT (product, period) IN A `period_price` CTE AND LEFT-JOIN IT.** It is SECURITY DEFINER and carries a `SET search_path`, so Postgres cannot inline it and every mention is a real call with two correlated subqueries: 18,558 invocations to resolve 15 products, 1,645 ms against 241 ms hoisted. 🔴 **Dropping SECURITY DEFINER does NOT fix it and must not be tried** — the inlined body still plans `SubPlan 1`/`SubPlan 2` once per row (1,193 ms vs 202 ms hoisted), three callers are not SECURITY DEFINER, and `source_of_sales_product_price_history` has RLS on with zero policies. 🔴 **Where the period varies row to row, join on the single key `product_code || '|' || period`** — the two-column join is planned as a merge on `period` alone (3,570,096 rows removed by join filter, 6,531 ms vs 3,209 ms); production holds no `|` in either column. Name the column `period_price`, never `factory_price`. Pinned by `tests/sales-reads-price-each-pair-once.test.ts` and `tests/closing-functions-price-once.test.ts`.
- 🔴 **`p_exclude_codes` IS NEVER TESTED WITH A BARE SUBLINK — WRITE `<> all (array(select upper(btrim(c)) from unnest(p_exclude_codes) as c))`.** A bare `<> ALL (select …)` is a SubPlan Postgres re-executes for EVERY candidate row: 1,322 ms against 357 ms hoisted on `phx_exec_customers`, both warm. 🔴 **`array_agg` IS NOT THE SAME FIX** — it gives NULL for an empty input and silently drops every row, where `ARRAY()` gives an empty array. Three guard shapes are live and all three are CORRECT, the unguarded `phx_marketing_roi_customer_dashboard` included. Full account, numbers and the NULL trap: `docs/performance-engineering-standards.md` §15–16. Pinned by `tests/sales-reads-exclude-codes-once.test.ts` over 9 functions and 11 sites. Known bare, measured 1 Nov 2026 and left: `phx_closing_channel_breakdown` (72 ms of 4,239) and `phx_customer_sales` (0 ms of 38).
- 🔴 **CUSTOMER COUNT READS A CLOSING MONTH IN ONE REQUEST, `phx_closing_counting_rows`, AND ITS COLUMNS ARE `COUNTING_ROW_SELECT`'S, IN ORDER** (25 Dec 2026, 8 to 10 s became under 3 s for Pedia) — `countingOnly` on `loadMonthlyClosingDetails` keeps every name and figure and leaves out the address, invoice reference, date, block, bonus and validation state, so never use it for a screen or file that shows one. A database without the function pages through the files; any other failure throws, never a short month. `customer-count-loader.ts` reads the lists no month changes once per view (`ClosingDetailsSharedReads`, `startSeatModelReads`). Pinned by `tests/customer-count-one-request-a-month.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (10):** `.claude/module-notes/sales-closing-sql.md` — open it before acting on anything this module's notes may cover.
