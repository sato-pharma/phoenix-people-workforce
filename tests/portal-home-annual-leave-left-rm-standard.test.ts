import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { landingSkips } from "../src/lib/employee-portal/home-snapshot.ts";

/**
 * PR #4411 fixed the Medical Rep portal home tile, which read `leaveEntitlementDays` — the raw
 * yearly grant — and never subtracted approved paid days already taken. The same latent bug sat
 * in two more dashboards that render an identical "leave balance" tile from the same snapshot:
 *
 *   - RmCommandCenter (rm-command-center.tsx), the Regional Manager home
 *   - StandardCommandCenter (portal-command-center.tsx), the fallback used for DSM/NSM/Training
 *     Manager/etc.
 *
 * Both now read `leaveDaysRemaining` (computed via getEmployeeAnnualLeaveBalanceDays, through
 * buildEmployeeEligibilityRows — see portal-home-annual-leave-left.test.ts for that math) instead
 * of `leaveEntitlementDays`.
 *
 * Two more pages had it until 31 Dec 2026: the Marketing Manager's home ("21 leave days remaining" to
 * someone who had taken all 21) and the Training Manager's module page ("leave balance"). The Marketing
 * Manager's also has to be READ: landingSkips had left the days-left read out for that home, because
 * nothing on it used them, so changing the word on the page alone would have shown nothing at all.
 *
 * PmGpmCommandCenter is DELIBERATELY untouched: it shows the raw entitlement labelled "annual
 * entitlement" on purpose, and must keep reading leaveEntitlementDays.
 */

function functionBody(source: string, marker: string): string {
  const start = source.indexOf(marker);
  assert.ok(start > 0, `${marker} must exist`);
  const nextFn = source.indexOf("\nfunction ", start + 1);
  const nextExported = source.indexOf("\nexport function ", start + 1);
  const candidates = [nextFn, nextExported].filter((index) => index > 0);
  return source.slice(start, candidates.length > 0 ? Math.min(...candidates) : undefined);
}

export function runPortalHomeAnnualLeaveLeftRmStandardTests() {
  // 1. RmCommandCenter must read leaveDaysRemaining, never fall back to the raw entitlement.
  {
    const source = readFileSync(
      new URL("../src/components/employee-portal/dashboards/rm-command-center.tsx", import.meta.url),
      "utf8",
    );
    const body = functionBody(source, "export function RmCommandCenter(");

    assert.match(body, /leaveDaysRemaining/, "RmCommandCenter must read leaveDaysRemaining");
    assert.ok(!body.includes("leaveEntitlementDays"), "RmCommandCenter must not fall back to the raw entitlement field");
    assert.match(
      body,
      /value: leaveDaysRemaining != null \? `\$\{leaveDaysRemaining\} days` : "—"/,
      "the RM tile's value must come from leaveDaysRemaining",
    );
    assert.match(body, /label: "annual leave left"/, 'the RM tile must be labelled "annual leave left"');
  }

  // 2. StandardCommandCenter (the DSM/NSM/Training Manager/etc. fallback) — same fix.
  {
    const source = readFileSync(new URL("../src/components/employee-portal/portal-command-center.tsx", import.meta.url), "utf8");
    const body = functionBody(source, "function StandardCommandCenter(");

    assert.match(body, /leaveDaysRemaining/, "StandardCommandCenter must read leaveDaysRemaining");
    assert.ok(!body.includes("leaveEntitlementDays"), "StandardCommandCenter must not fall back to the raw entitlement field");
    assert.match(
      body,
      /value: leaveDaysRemaining != null \? `\$\{leaveDaysRemaining\} days` : "—"/,
      "the StandardCommandCenter tile's value must come from leaveDaysRemaining",
    );
    assert.match(body, /label: "annual leave left"/, 'the StandardCommandCenter tile must be labelled "annual leave left"');

    // 3. PmGpmCommandCenter is a DIFFERENT, intentional tile ("annual entitlement") and must be
    // left alone — this pins that the fix did not spread there by a global find/replace.
    const pmGpmBody = functionBody(source, "function PmGpmCommandCenter(");
    assert.match(pmGpmBody, /leaveEntitlementDays/, "PmGpmCommandCenter must keep reading the raw entitlement — this is by design");
  }

  // 4. The Marketing Manager's home and the Training Manager's module page.
  {
    const page = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    const marketing = page("src/components/employee-portal/dashboards/marketing-manager-command-center.tsx");
    assert.match(
      marketing,
      /<Suspense fallback=\{null\}>\s*<AwaitCard value=\{snapshot\.leaveLeftCard \?\? leaveDaysRemaining\}>\s*\{\(daysLeft\) =>[\s\S]{0,140}?Annual leave left: \{vacationDaysLabel\(daysLeft\)\}/,
      "the Marketing Manager reads the days left, and the page does not wait for them",
    );
    assert.ok(!marketing.includes("leaveEntitlementDays"), "and never the year's whole entitlement");

    const training = page("app/employee-portals/training-manager/page.tsx");
    assert.match(
      training,
      /value: leaveDaysRemaining != null \? `\$\{leaveDaysRemaining\} days` : "—",\s*label: "annual leave left"/,
      "the Training Manager's page reads the days left, and calls them that",
    );
    assert.ok(!training.includes("leaveEntitlementDays"), "and never the year's whole entitlement");
  }

  // The landing never waits for a card: on that home the figure arrives still running.
  {
    const snapshot = readFileSync(new URL("../src/lib/employee-portal/home-snapshot.ts", import.meta.url), "utf8");
    assert.match(snapshot, /const streamLeaveLeft = streamLandingCards && role === "Marketing Manager";/);
    assert.match(snapshot, /streamLeaveLeft \? Promise\.resolve\(null\) : repCards/, "the page itself does not wait for it");
    assert.match(snapshot, /leaveLeftCard: streamLeaveLeft \? leaveDaysRemainingPromise : leaveDaysRemaining,/);
  }

  // 5. A home that shows the days left must have them read: a skipped read arrives as null and the line vanishes.
  for (const role of ["Marketing Manager", "Regional Manager", "Training Manager", "Medical Rep"]) {
    assert.equal(landingSkips(role).leaveLeft, false, `${role}: the home shows the days left, so they must be read`);
  }
  for (const role of ["Product Manager", "Group Product Manager", "District Manager", "National Sales Manager"]) {
    assert.equal(landingSkips(role).leaveLeft, true, `${role}: nothing on that home shows the days left`);
  }
}
