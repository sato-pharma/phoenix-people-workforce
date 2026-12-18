import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import { isReadTimeout, retryReadOnceOnTimeout } from "../src/lib/phoenix-crm/read-retry.ts";

/**
 * BUSINESS REVIEW SURVIVES A SLOW DATABASE REPLY (owner, 18 Dec 2026: "Fix Business Review"). On 7 Dec at 10:20
 * Cairo the page failed with "Business Review: could not read your employee record — AbortError: Supabase request
 * timed out.": the viewer's own line, read beside the organogram while the page works out what he may see.
 *
 * Pinned here:
 *   - the scope snapshot (the organogram and the viewer's line, read together) is tried once more on a timeout,
 *     through the shared `retryReadOnceOnTimeout` (its own rules: tests/read-timeout-retry.test.ts);
 *   - the page's own wrapped messages still count as a timeout, so the retry actually fires for them;
 *   - a real database answer wrapped the same way (a statement timeout, a refusal) is never retried;
 *   - a timeout answered on the second try reaches the page; a second timeout still fails, and never a third try.
 */
const source = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

const timeout = () => Object.assign(new Error("Supabase request timed out."), { name: "AbortError" });

export async function runBusinessReviewSlowDbTests(): Promise<void> {
  const scope = source("src/lib/business-review/portal-scope.ts");
  assert.ok(scope.includes('import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";'), "uses the shared one-more-try rule");
  const loader = scope.slice(scope.indexOf("export async function loadReviewPortalScope("));
  assert.match(
    loader,
    /const org = await retryReadOnceOnTimeout\(\(\) =>\s*loadReviewOrgSnapshot\(\{ needsLineName, needsSeats: SEAT_SCOPE_ROLES\.has\(input\.sessionRole\) \}\),\s*\);/,
    "HEADLINE: the scope snapshot is tried once more on a timeout",
  );
  assert.equal((scope.match(/\bloadReviewOrgSnapshot\(/g) ?? []).length, 2, "its definition and the one call inside the retry, nothing else");

  // The page wraps the client's error in its own words; the retry must still see it as a timeout.
  for (const message of [
    "Business Review: could not read your employee record — AbortError: Supabase request timed out.",
    "Business Review: could not read your line — AbortError: Supabase request timed out.",
    "Business Review: could not read the organogram — Supabase request timed out.",
  ]) {
    assert.ok(isReadTimeout(new Error(message)), `HEADLINE: a timeout in the page's own words is retried: ${message}`);
  }
  for (const message of [
    "Business Review: could not read your employee record — canceling statement due to statement timeout",
    "Business Review: could not read the organogram — permission denied for view au_v_org_tree_sales",
  ]) {
    assert.ok(!isReadTimeout(new Error(message)), `a database answer is never retried: ${message}`);
  }

  // The behaviour the page relies on, in the snapshot's own shape.
  let reads = 0;
  const snapshot = await retryReadOnceOnTimeout(async () => {
    reads += 1;
    if (reads === 1) throw new Error(`Business Review: could not read your employee record — ${timeout().name}: ${timeout().message}`);
    return { seats: [], lineNameByHrId: { "MR-1": "Pedia" } };
  });
  assert.deepEqual(snapshot, { seats: [], lineNameByHrId: { "MR-1": "Pedia" } }, "a timeout answered on the second try reaches the page");
  assert.equal(reads, 2, "after exactly one more try");

  let calls = 0;
  await assert.rejects(
    retryReadOnceOnTimeout(async () => {
      calls += 1;
      throw timeout();
    }),
    /timed out/,
    "a second timeout still fails, to the page's error",
  );
  assert.equal(calls, 2, "never a third try");
}
