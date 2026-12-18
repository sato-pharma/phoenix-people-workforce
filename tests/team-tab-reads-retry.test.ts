import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import { retryReadOnceOnTimeout } from "../src/lib/phoenix-crm/read-retry.ts";

/**
 * THE TEAM TAB'S PLAN REVIEWS SURVIVE A SLOW DATABASE REPLY (owner, 18 Dec 2026: "Fix Plan reviews"). On 16 Dec at
 * 10:58 Cairo one burst of lost requests failed all three of the tab's reads within a second (the week's plans twice,
 * the month's plans three times, the team once), each after its 15 seconds.
 *
 * Pinned here:
 *   - each of the three GETs repeats the viewer and its read once on a timeout, through the shared
 *     `retryReadOnceOnTimeout` (its own rules: tests/read-timeout-retry.test.ts);
 *   - the permission is still checked first, outside the retry, so a refusal is never asked twice;
 *   - a SAVE is never retried: the monthly decision (POST) stays a single call;
 *   - a timeout answered on the second try reaches the screen; a second timeout still fails, to the tab's error and Retry;
 *   - the same for the plan copy's read (owner, 18 Dec 2026: "Fix Copy plan"); the copy's save is the plan save;
 *   - and for the Phoenix CRM home (owner, 18 Dec 2026: "Fix CRM home"), its stages still timed;
 *   - and for the Add Visit form's read (owner, 18 Dec 2026: "Fix Add Visit"), while saving a visit is never retried;
 *   - and for the rep's commitments, "What you said you would do" (owner, 18 Dec 2026: "Fix commitments").
 */
const source = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

const ROUTES = [
  { path: "app/api/phoenix-crm/plans/reviews/route.ts", loader: "loadPlanReviews" },
  { path: "app/api/phoenix-crm/monthly-plans/reviews/route.ts", loader: "loadMonthlyPlanReviews" },
  { path: "app/api/phoenix-crm/team/route.ts", loader: "loadTeamView" },
  // "Copy last week", "Copy last month" and "Copy a day" (owner, 18 Dec 2026: "Fix Copy plan"): three failures on
  // 16 Dec at 16:30 Cairo, within a second. A read: the copy is saved later through the ordinary plan save.
  { path: "app/api/phoenix-crm/plans/copy-source/route.ts", loader: "loadPlanCopySource" },
  // "What you said you would do" (owner, 18 Dec 2026: "Fix commitments"): failed once on 15 Dec at 20:09 Cairo. A read
  // only: there is no POST, a commitment closes by going back to the customer (tests/phoenix-crm-commitments.test.ts).
  { path: "app/api/phoenix-crm/commitments/route.ts", loader: "loadRepCommitments" },
] as const;

const timeout = () => Object.assign(new Error("Supabase request timed out."), { name: "AbortError" });

export async function runTeamTabReadsRetryTests(): Promise<void> {
  for (const { path, loader } of ROUTES) {
    const route = source(path);
    const get = route.slice(route.indexOf("export async function GET("), route.indexOf("export async function POST(") === -1 ? undefined : route.indexOf("export async function POST("));
    assert.ok(route.includes('import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";'), `${path}: uses the shared one-more-try rule`);
    const retried = new RegExp(
      `retryReadOnceOnTimeout\\(async \\(\\) => \\{\\s*const viewer = await resolvePhoenixCrmViewer\\(access\\);\\s*return ${loader}\\(viewer, `,
    );
    assert.match(get, retried, `HEADLINE: ${path}: the viewer and ${loader} are tried once more on a timeout`);
    assert.equal((get.match(new RegExp(`\\b${loader}\\(`, "g")) ?? []).length, 1, `${path}: and read nowhere outside the retry`);
    assert.ok(
      get.indexOf('await assertPermission(access, "phoenix_crm", "read");') !== -1 &&
        get.indexOf('await assertPermission(access, "phoenix_crm", "read");') < get.indexOf("retryReadOnceOnTimeout("),
      `${path}: the permission is checked first, outside the retry`,
    );
  }

  // The Phoenix CRM home (owner, 18 Dec 2026: "Fix CRM home"): every rep's way in, "Could not open Phoenix CRM" twice on
  // 16 Dec. Its stages stay timed for the Server-Timing header (tests/performance-phase-3.test.ts).
  {
    const path = "app/api/phoenix-crm/overview/route.ts";
    const route = source(path);
    assert.ok(route.includes('import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";'), `${path}: uses the shared one-more-try rule`);
    assert.match(
      route,
      /retryReadOnceOnTimeout\(async \(\) => \{\s*const viewer = await timer\.measure\("viewer", \(\) => resolvePhoenixCrmViewer\(access\)\);\s*return timer\.measure\("load", \(\) => loadPhoenixCrmOverview\(viewer\)\);/,
      `HEADLINE: ${path}: the viewer and the CRM home's read are tried once more on a timeout, still timed`,
    );
    assert.equal((route.match(/\bloadPhoenixCrmOverview\(/g) ?? []).length, 1, `${path}: and read nowhere outside the retry`);
    assert.ok(
      route.indexOf('await assertPermission(access, "phoenix_crm", "read");') < route.indexOf("retryReadOnceOnTimeout("),
      `${path}: the permission is checked first, outside the retry`,
    );
  }

  // The Add Visit form (owner, 18 Dec 2026: "Fix Add Visit"): "Could not open Add Visit" on 8 and 15 Dec. Its read only;
  // the visit is saved by POST /visits, which never goes through the retry. Its stages stay timed.
  {
    const path = "app/api/phoenix-crm/visits/form/route.ts";
    const route = source(path);
    assert.ok(route.includes('import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";'), `${path}: uses the shared one-more-try rule`);
    assert.match(
      route,
      /retryReadOnceOnTimeout\(async \(\) => \{\s*const viewer = await timer\.measure\("viewer", \(\) => resolvePhoenixCrmViewer\(access\)\);\s*return await timer\.measure\("load", \(\) => loadVisitForm\(viewer, /,
      `HEADLINE: ${path}: the viewer and the Add Visit form's read are tried once more on a timeout, still timed`,
    );
    assert.equal((route.match(/\bloadVisitForm\(/g) ?? []).length, 1, `${path}: and read nowhere outside the retry`);
    assert.ok(
      route.indexOf('await assertPermission(access, "phoenix_crm", "create");') < route.indexOf("retryReadOnceOnTimeout("),
      `${path}: the permission is checked first, outside the retry`,
    );
    const save = source("app/api/phoenix-crm/visits/route.ts");
    assert.ok(save.includes("saveVisit(") && !save.includes("retryReadOnceOnTimeout"), "HEADLINE: saving a visit is never tried twice");
  }

  // A save is never retried.
  const monthly = source("app/api/phoenix-crm/monthly-plans/reviews/route.ts");
  const post = monthly.slice(monthly.indexOf("export async function POST("));
  assert.ok(post.includes("const plan = await decideMonthlyPlan(viewer, body);"), "the monthly decision is one call");
  assert.ok(!post.includes("retryReadOnceOnTimeout"), "HEADLINE: a decision (a save) is never tried twice");

  // The behaviour the routes rely on, in the routes' own shape: a viewer that timed out once, then answered.
  let viewerCalls = 0;
  const resolveViewer = async () => {
    viewerCalls += 1;
    if (viewerCalls === 1) throw timeout();
    return { hrId: "viewer" };
  };
  const reviews = await retryReadOnceOnTimeout(async () => ({ for: (await resolveViewer()).hrId, rows: 3 }));
  assert.deepEqual(reviews, { for: "viewer", rows: 3 }, "a timeout answered on the second try reaches the screen");
  assert.equal(viewerCalls, 2, "after exactly one more try");

  let calls = 0;
  await assert.rejects(
    retryReadOnceOnTimeout(async () => {
      calls += 1;
      throw timeout();
    }),
    /timed out/,
    "a second timeout still fails, to the tab's error and its Retry",
  );
  assert.equal(calls, 2, "never a third try");
}
