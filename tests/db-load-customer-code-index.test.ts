import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { stripSqlComments } from "./support/comment-strip.ts";

/**
 * The two lookups behind the 21 Dec 2026 database saturation keep the indexes that answer them.
 *
 * On 21 Dec 2026, 15:29–15:50 Cairo, the database host saturated and every screen that waited past 15 s
 * failed. The costliest statement on production over 15–21 Dec (pg_stat_statements) was
 * `source_of_sales_customer_map where customer_code = any($1)` from `loadSheetPharmacies`
 * (src/lib/venues/distributor-address-pin-service.ts): 58,234 calls at 122.8 ms mean, 14.5% of ALL statement
 * time, because no index led with customer_code (the unique key is (distributor_code, customer_code), and the
 * customer_code indexes are partial `where active` while the read has no active filter). Production EXPLAIN for
 * the same lookup went from 85 ms to 1.5 ms with the index. The same function reads `geo_locations` by
 * `source_key` alone against a (source_type, source_key) key: 44,014 calls at 11.7 ms.
 *
 * Three things are pinned:
 *   1. The migration creates both indexes on exactly those columns, plain and NOT partial — a `where active`
 *      index cannot answer a read that has no active filter, which is the defect itself.
 *   2. The production schema baseline carries both, so the nightly drift check expects them.
 *   3. No later migration drops either one as a duplicate of the composite keys.
 */

const MIGRATION_DIR = "supabase/migrations";
const MIGRATION = "20261221231728_index_customer_code_and_geo_source_key.sql";
const BASELINE = "supabase/schema/production.sql";

const INDEXES = [
  {
    name: "source_of_sales_customer_map_customer_code_btree_idx",
    on: "public.source_of_sales_customer_map using btree (customer_code)",
    why: "loadSheetPharmacies reads the map by customer_code alone with no active filter: 122.8 ms a call and 14.5% of all statement time without it",
  },
  {
    name: "geo_locations_source_key_lookup_idx",
    on: "public.geo_locations using btree (source_key)",
    why: "loadSheetPharmacies reads geo_locations by source_key alone against a (source_type, source_key) key: 44,014 calls at 11.7 ms",
  },
] as const;

function read(rel: string): string {
  return readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

/** Whitespace collapsed and lower-cased, so a pin reads the SQL and not its layout. */
function flat(sql: string): string {
  return sql.replace(/\s+/g, " ").trim().toLowerCase();
}

export function runDbLoadCustomerCodeIndexTests(): void {
  // ── 1. The migration creates both, plain and whole-table ─────────────────────────────────────
  const sql = flat(stripSqlComments(read(`${MIGRATION_DIR}/${MIGRATION}`)));
  for (const index of INDEXES) {
    const statement = `create index if not exists ${index.name} on ${index.on}`;
    const at = sql.indexOf(statement);
    assert.notEqual(at, -1, `${MIGRATION} must create ${index.name} on ${index.on}: ${index.why}`);
    const end = sql.indexOf(";", at);
    assert.ok(
      !sql.slice(at, end).includes(" where "),
      `${index.name} must not be partial: the read has no active filter, so a partial index cannot answer it — that was the defect`,
    );
  }
  assert.ok(
    !/create\s+(unique\s+)?index\s+concurrently/.test(sql),
    "a migration runs in a transaction and CONCURRENTLY refuses one",
  );

  // ── 2. The production baseline expects both ───────────────────────────────────────────────────
  const baseline = flat(read(BASELINE));
  for (const index of INDEXES) {
    assert.ok(
      baseline.includes(`create index ${index.name} on ${index.on};`),
      `${BASELINE} must carry ${index.name}, or the nightly drift check reads the live index as drift`,
    );
  }

  // ── 3. No later migration drops either one ────────────────────────────────────────────────────
  const later = readdirSync(new URL(`../${MIGRATION_DIR}/`, import.meta.url))
    .filter((name) => name.endsWith(".sql") && name > MIGRATION)
    .sort();
  for (const name of later) {
    const text = flat(stripSqlComments(read(`${MIGRATION_DIR}/${name}`)));
    for (const index of INDEXES) {
      assert.ok(
        !new RegExp(`drop index (concurrently )?(if exists )?(public\\.)?${index.name}\\b`).test(text),
        `${name} drops ${index.name}: it is not a duplicate of the composite key — ${index.why}`,
      );
    }
  }
}
