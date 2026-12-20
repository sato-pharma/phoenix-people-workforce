import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  HOME_OWED_VISIBLE_ROWS,
  REP_DEVELOPMENT_PORTAL_PATH,
  homeOwedCoachingCard,
} from "../src/lib/coaching/rep-development/home-owed.ts";
import type { OwedCoachingDayView } from "../src/lib/coaching/rep-development/service.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * A District Manager's owed Field Coaching Reports on his portal home (owner, 20 Dec 2026: "show District
 * Managers their owed coaching reports on their home page"). What this pins:
 *
 *   1. nothing owed is no card at all, never an empty heading or a "0 owed";
 *   2. the headline counts every owed entry, and the rows are the oldest five with the rest counted;
 *   3. each row opens that rep's Field Coaching Report tab, on his draft when he has one and on his shared
 *      report when only the off-plan reason is left, in the gate's own words;
 *   4. the District Manager's home streams the card under its own Suspense, and the list is Rep
 *      Development's own owed list, for the District Manager only.
 */

function owed(overrides: Partial<OwedCoachingDayView>): OwedCoachingDayView {
  return {
    date: "2027-01-02",
    draftReportId: null,
    kind: "report",
    kindLabel: "Write the report",
    label: "Sat 2 Jan",
    offPlan: false,
    repHrId: "CN-0013",
    repName: "Ahmed Ali",
    sharedReportId: null,
    ...overrides,
  };
}

export function runRepDevelopmentHomeOwedTests() {
  // 1. Nothing owed: no card.
  assert.equal(homeOwedCoachingCard([]), null, "a District Manager who owes nothing gets no card on his home");

  // 2 and 3. One owed report with no draft: the rep's coaching tab, no report chosen.
  const one = homeOwedCoachingCard([owed({})]);
  assert.ok(one, "one owed report is a card");
  assert.equal(one.headline, "1 owed. Your next weekly plan waits for it.");
  assert.equal(one.moreCount, 0);
  assert.deepEqual(one.rows, [
    {
      dayLabel: "Sat 2 Jan",
      href: `${REP_DEVELOPMENT_PORTAL_PATH}/CN-0013`,
      key: "CN-0013|2027-01-02|report",
      kindLabel: "Write the report",
      repName: "Ahmed Ali",
    },
  ]);
  assert.equal(one.listHref, REP_DEVELOPMENT_PORTAL_PATH);

  // His own draft opens; an off-plan reason opens the shared report it is added to.
  const draft = homeOwedCoachingCard([owed({ draftReportId: "draft-1" })]);
  assert.equal(draft?.rows[0]?.href, `${REP_DEVELOPMENT_PORTAL_PATH}/CN-0013?report=draft-1`, "his started draft is what the row opens");
  const offPlan = homeOwedCoachingCard([
    owed({ kind: "offPlanReason", kindLabel: "Not in your plan: choose why you changed it", offPlan: true, sharedReportId: "shared-9" }),
  ]);
  assert.equal(offPlan?.rows[0]?.href, `${REP_DEVELOPMENT_PORTAL_PATH}/CN-0013?report=shared-9`, "the reason opens the shared report it belongs to");
  assert.equal(offPlan?.rows[0]?.kindLabel, "Not in your plan: choose why you changed it", "the row says what it asks, in the gate's words");

  // An HR ID that needs escaping is escaped once.
  assert.equal(homeOwedCoachingCard([owed({ repHrId: "CN 1/2" })])?.rows[0]?.href, `${REP_DEVELOPMENT_PORTAL_PATH}/CN%201%2F2`);

  // Seven owed: the headline counts all seven, the card lists the oldest five, the rest are counted.
  const seven = Array.from({ length: 7 }, (_, index) =>
    owed({ date: `2027-01-0${index + 2}`, label: `Day ${index + 2}`, repHrId: `CN-${index + 1}`, repName: `Rep ${index + 1}` }),
  );
  const many = homeOwedCoachingCard(seven);
  assert.ok(many);
  assert.equal(many.headline, "7 owed. Your next weekly plan waits for them.");
  assert.equal(many.rows.length, HOME_OWED_VISIBLE_ROWS);
  assert.deepEqual(
    many.rows.map((row) => row.repName),
    ["Rep 1", "Rep 2", "Rep 3", "Rep 4", "Rep 5"],
    "the oldest five, in the list's own order",
  );
  assert.equal(many.moreCount, 2, "the two past the fifth are counted, never dropped silently");

  // 4. The District Manager's home streams it; the list is Rep Development's own, for him only.
  const read = (relative: string) => stripComments(readFileSync(path.join(process.cwd(), relative), "utf8"));
  const dsm = read("src/components/employee-portal/dashboards/dsm-command-center.tsx");
  assert.match(
    dsm,
    /<Suspense fallback=\{null\}>\s*<FieldCoachingOwedCard access=\{access\} \/>\s*<\/Suspense>/,
    "the District Manager's home streams the owed card under its own Suspense and never waits for it",
  );
  const card = read("src/components/employee-portal/dashboards/field-coaching-owed-card.tsx");
  assert.match(card, /homeOwedCoachingCard\(await timedCard\("field_coaching_owed", getDistrictManagerOwedCoaching\(access\)\)\)/);
  assert.match(card, /if \(!card\) return null;/, "no owed entry, no card");
  const service = read("src/lib/coaching/rep-development/service.ts");
  const body = service.slice(service.indexOf("export async function getDistrictManagerOwedCoaching"));
  assert.match(
    body.slice(0, 600),
    /access\.role !== "District Manager" \|\| !canOpenRepDevelopment\(access\)\) return \[\];[\s\S]*workspaceOwed\(/,
    "the home reads Rep Development's own owed list, for a District Manager who may open Rep Development, and nobody else",
  );
}
