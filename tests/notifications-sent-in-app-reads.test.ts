import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

/**
 * The nightly notification checks read the sent in-app deliveries cheaply (owner, 30 Nov 2026: "the system
 * is deadly unacceptable slow" → "cut those four reads").
 *
 * The database (2 cores) reached 98% busy. Two checks in notifications-integrity.ts each walked EVERY sent
 * in-app delivery — 82,230 rows — with an OFFSET walk: 83 pages at 867 ms and 210,827 buffer pages each.
 *
 *   1. The category check counts in SQL: phx_sent_in_app_delivery_categories(), one call, never the rows.
 *   2. The recipient check, which needs the rows (the bell's visibility rule is TypeScript), seeks on id.
 *   3. The function is read-only and callable by the service role alone, and the seek has its index.
 */

const SOURCE = "src/lib/reconciliation/checks/notifications-integrity.ts";
const MIGRATION = "supabase/migrations/20261130132316_sent_in_app_delivery_categories.sql";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** The source from `async function <name>(` to the next top-level function or const. */
function body(source: string, name: string): string {
  const start = source.indexOf(`async function ${name}(`);
  assert.ok(start >= 0, `${name} must exist`);
  const next = source.slice(start + 1).search(/\n(?:async function |function |const )/);
  return next < 0 ? source.slice(start) : source.slice(start, start + 1 + next);
}

export function runNotificationsSentInAppReadsTests(): void {
  const code = stripComments(read(SOURCE));

  // ── 1. The category check counts in SQL ─────────────────────────────────────────────────────────
  {
    const categories = body(code, "loadSentInAppCategories");
    assert.match(categories, /\.rpc\("phx_sent_in_app_delivery_categories"\)/, "one call answers every category");
    assert.match(categories, /if \(error\) throw error;/, "a failed read is thrown, never read as no deliveries");
    assert.match(categories, /\|\| "\(no category\)"/, "an empty category keeps the name the report always gave it");

    const from = code.indexOf("const sentInAppMustBeBellRenderable");
    assert.ok(from >= 0, "the category check exists");
    const to = code.indexOf("\nconst ", from + 1);
    const check = code.slice(from, to < 0 ? code.length : to);
    assert.match(check, /await loadSentInAppCategories\(\)/, "the category check reads the counts");
    assert.doesNotMatch(check, /loadSentInAppDeliveries\(/, "and never downloads every delivery to count them");
  }

  // ── 2. The recipient check seeks on id ──────────────────────────────────────────────────────────
  {
    const deliveries = body(code, "loadSentInAppDeliveries");
    assert.match(deliveries, /fetchAllRowsKeyset</, "a keyset walk");
    assert.doesNotMatch(deliveries, /fetchAllRows</, "never the OFFSET walk that re-reads every earlier page");
    assert.match(deliveries, /cursorColumn: "id"/, "seeking on id");
    assert.match(deliveries, /\.eq\("channel", "in_app"\)\s*\.eq\("status", "sent"\)/, "the sent in-app deliveries, and only those");
    assert.doesNotMatch(deliveries, /category/, "the category is the counting call's, not this read's");
  }

  // ── 3. The function and its index ───────────────────────────────────────────────────────────────
  {
    const sql = read(MIGRATION).replace(/--.*$/gm, "");
    const start = sql.indexOf("create or replace function public.phx_sent_in_app_delivery_categories()");
    assert.ok(start >= 0, "the function is created with no arguments");
    const fn = sql.slice(start, sql.indexOf("$$;", start));
    assert.match(fn, /\n\s*stable\n\s*security invoker\n\s*set search_path = ''/, "read-only, as its caller, with an empty search path");
    assert.doesNotMatch(fn, /\b(insert|update|delete|truncate)\b/i, "it writes nothing");
    assert.match(fn, /where d\.channel = 'in_app'\s+and d\.status = 'sent'/, "the same deliveries the check counted");
    assert.match(fn, /coalesce\(nullif\(btrim\(e\.category\), ''\), '\(no category\)'\)/, "the category named as the check named it");
    assert.match(
      sql,
      /revoke execute on function public\.phx_sent_in_app_delivery_categories\(\) from public, anon, authenticated;\s*grant execute on function public\.phx_sent_in_app_delivery_categories\(\) to service_role;/,
      "the browser roles cannot call it; the service role can",
    );
    assert.match(
      sql,
      /create index if not exists notification_deliveries_channel_status_id_idx\s+on public\.notification_deliveries \(channel, status, id\);/,
      "the keyset walk has its index",
    );
  }
}
