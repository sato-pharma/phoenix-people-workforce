import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  FIELD_COACHING_BOARD_PORTAL_HREF,
  FIELD_COACHING_START_NOTICE_LAST_DAY,
  HOME_OWED_VISIBLE_ROWS,
  REP_DEVELOPMENT_PORTAL_PATH,
  fieldCoachingStartNotice,
  homeOwedCoachingCard,
  homeRegionOwedCard,
  homeRepAwaitingCoachingCard,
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
 *      Development's own owed list, for the District Manager only;
 *   5. the first week's notice (2 to 8 January 2027) says the reports now count, for a District Manager
 *      only, and shows even when nothing is owed yet.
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
  assert.match(card, /if \(!card && !notice\) return null;/, "no owed entry and no first-week notice, no card");
  assert.match(
    card,
    /fieldCoachingStartNotice\(\{\s*isDistrictManager: access\.role === "District Manager" && canOpenRepDevelopment\(access\),\s*today: todayInCairo\(\),\s*\}\)/,
    "the first-week notice is for a District Manager who may open Rep Development, on today's Cairo date",
  );

  // 5. The first week's notice (owner, 20 Dec 2026: "Add the 2 Jan notice"): Saturday 2 to Friday 8 January
  // 2027, for a District Manager only, whether or not he owes anything yet.
  assert.equal(FIELD_COACHING_START_NOTICE_LAST_DAY, "2027-01-08", "the notice covers the first plan week, Saturday to Friday");
  const dm = (today: string) => fieldCoachingStartNotice({ isDistrictManager: true, today });
  assert.equal(dm("2027-01-01"), null, "no notice before the reports start to count");
  assert.equal(dm("2027-01-09"), null, "no notice once the first week is over: the owed card is the reminder");
  assert.equal(fieldCoachingStartNotice({ isDistrictManager: false, today: "2027-01-02" }), null, "the notice is the District Manager's alone");
  const first = dm("2027-01-02");
  assert.ok(first, "the first morning carries the notice, though nothing is owed yet");
  assert.equal(first.title, "Starting today, your Field Coaching Reports count.");
  assert.equal(dm("2027-01-08")?.title, "Since Saturday 2 January, your Field Coaching Reports count.", "the last day of the week still carries it");
  assert.deepEqual(first.lines, [
    "Every day a rep records a double visit with you needs a Field Coaching Report, shared with the rep. A saved draft does not count.",
    "A planned day with no double visit needs a reason, and so does a day with a rep you had not planned.",
    "Your next weekly plan cannot be sent while any of these is missing.",
  ]);
  const service = read("src/lib/coaching/rep-development/service.ts");
  const body = service.slice(service.indexOf("export async function getDistrictManagerOwedCoaching"));
  assert.match(
    body.slice(0, 600),
    /access\.role !== "District Manager" \|\| !canOpenRepDevelopment\(access\)\) return \[\];[\s\S]*workspaceOwed\(/,
    "the home reads Rep Development's own owed list, for a District Manager who may open Rep Development, and nobody else",
  );
}

/**
 * A Regional Manager's home: which of his District Managers owe (owner, 20 Dec 2026: "show Regional Managers
 * which District Managers owe coaching reports"). What this pins:
 *
 *   1. nobody owing is no card;
 *   2. one row per District Manager who owes, the most owed first, reports and reasons counted apart, since
 *      his oldest day; the headline says how many of the region's District Managers owe;
 *   3. the card opens the Field coaching board;
 *   4. the Regional Manager's home streams it, and his District Managers are the board's own, for him only.
 */
export function runRepDevelopmentHomeRegionOwedTests() {
  assert.equal(homeRegionOwedCard({ districtManagerCount: 6, owing: [] }), null, "nobody owing, no card");
  assert.equal(
    homeRegionOwedCard({ districtManagerCount: 6, owing: [{ days: [], managerHrId: "B-1", managerName: "Nobody Owes" }] }),
    null,
    "a District Manager with an empty list is not owing",
  );

  const card = homeRegionOwedCard({
    districtManagerCount: 6,
    owing: [
      { days: [{ date: "2027-01-05", kind: "report" }], managerHrId: "B-2", managerName: "Ola One" },
      {
        days: [
          { date: "2027-01-04", kind: "report" },
          { date: "2027-01-02", kind: "reason" },
          { date: "2027-01-06", kind: "report" },
          { date: "2027-01-07", kind: "offPlanReason" },
        ],
        managerHrId: "B-3",
        managerName: "Dina Four",
      },
    ],
  });
  assert.ok(card);
  assert.equal(card.headline, "2 of 6 District Managers owe Field Coaching Reports.");
  assert.equal(card.boardHref, FIELD_COACHING_BOARD_PORTAL_HREF);
  assert.equal(FIELD_COACHING_BOARD_PORTAL_HREF, `${REP_DEVELOPMENT_PORTAL_PATH}#board`, "the board is Rep Development's #board tab");
  assert.deepEqual(
    card.rows.map((row) => [row.managerName, row.detail, row.since]),
    [
      ["Dina Four", "2 reports · 2 reasons", "since Sat 2 Jan"],
      ["Ola One", "1 report", "since Tue 5 Jan"],
    ],
    "the most owed first; reports and reasons counted apart, never added; since the oldest day",
  );

  const one = homeRegionOwedCard({ districtManagerCount: 1, owing: [{ days: [{ date: "2027-01-02", kind: "reason" }], managerHrId: "B-4", managerName: "Sami" }] });
  assert.equal(one?.headline, "1 of 1 District Manager owes Field Coaching Reports.");
  assert.equal(one?.rows[0]?.detail, "1 reason");

  const read = (relative: string) => stripComments(readFileSync(path.join(process.cwd(), relative), "utf8"));
  assert.match(
    read("src/components/employee-portal/dashboards/rm-command-center.tsx"),
    /<Suspense fallback=\{null\}>\s*<RegionCoachingOwedCard access=\{access\} \/>\s*<\/Suspense>/,
    "the Regional Manager's home streams the card under its own Suspense and never waits for it",
  );
  const cardSource = read("src/components/employee-portal/dashboards/region-coaching-owed-card.tsx");
  assert.match(cardSource, /homeRegionOwedCard\(await timedCard\("region_coaching_owed", getRegionOwedCoachingByManager\(access\)\)\)/);
  assert.match(cardSource, /if \(!card\) return null;/, "nobody owing, no card");
  const service = read("src/lib/coaching/rep-development/service.ts");
  const body = service.slice(service.indexOf("export async function getRegionOwedCoachingByManager"), service.indexOf("/** A year's three forms"));
  assert.match(body, /access\.role !== "Regional Manager" \|\| !canOpenFieldCoachingBoard\(access\)\) return none;/, "for a Regional Manager only");
  assert.match(
    body,
    /isRepDevelopmentRep\(rep\) \|\| !canReadRepAsManager\(access, rep, chainIndex\)\) continue;[\s\S]*isRepDevelopmentFiller\(manager\)/,
    "his District Managers are the board's: the District Manager of each active rep he may read",
  );
  assert.match(body, /loadOwedFieldCoachingDaysByManager\(\{[\s\S]*to: currentCairoDateOnlyIso\(\)/, "the same owed list as the District Manager's own home, up to today");
}

/**
 * A Medical Rep's home: the Field Coaching Reports shared with him that wait for his acknowledgement
 * (owner, 20 Dec 2026: "Add the rep card"). What this pins:
 *
 *   1. nothing waiting is no card;
 *   2. the oldest five, each opening that report on his own record's Field Coaching Report tab, with who
 *      wrote it and the day, and the rest counted;
 *   3. the rep's home streams it under its own Suspense;
 *   4. the read is the rep's own shared, unacknowledged reports, never a day that did not take place, for a
 *      Medical Rep whose door to Rep Development is open, and nobody else.
 */
export function runRepDevelopmentHomeRepAwaitingTests() {
  assert.equal(homeRepAwaitingCoachingCard({ repHrId: "CN-0013", reports: [] }), null, "nothing waiting, no card on the rep's home");

  const one = homeRepAwaitingCoachingCard({
    repHrId: "CN-0013",
    reports: [{ coachName: "Shabaan Lobna", reportId: "r-1", visitDate: "2026-12-19" }],
  });
  assert.ok(one, "one shared report waiting is a card");
  assert.equal(one.headline, "1 report waits for you to read and acknowledge.");
  assert.deepEqual(one.rows, [
    { coachName: "Shabaan Lobna", dayLabel: "Sat 19 Dec", href: `${REP_DEVELOPMENT_PORTAL_PATH}/CN-0013?report=r-1`, key: "r-1" },
  ]);
  assert.equal(one.listHref, `${REP_DEVELOPMENT_PORTAL_PATH}/CN-0013`, "the list opens his own record, on the Field Coaching Report tab");
  assert.equal(one.moreCount, 0);

  const seven = homeRepAwaitingCoachingCard({
    repHrId: "CN-0013",
    reports: Array.from({ length: 7 }, (_, index) => ({
      coachName: `Coach ${7 - index}`,
      reportId: `r-${7 - index}`,
      visitDate: `2026-12-${String(20 - index).padStart(2, "0")}`,
    })),
  });
  assert.ok(seven);
  assert.equal(seven.headline, "7 reports wait for you to read and acknowledge.");
  assert.deepEqual(
    seven.rows.map((row) => row.dayLabel),
    ["Mon 14 Dec", "Tue 15 Dec", "Wed 16 Dec", "Thu 17 Dec", "Fri 18 Dec"],
    "the oldest five first, whatever order the read gave them in",
  );
  assert.equal(seven.moreCount, 2, "the two past the fifth are counted, never dropped silently");

  const read = (relative: string) => stripComments(readFileSync(path.join(process.cwd(), relative), "utf8"));
  assert.match(
    read("src/components/employee-portal/portal-command-center.tsx"),
    /<Suspense fallback=\{null\}>\s*<RepCoachingAwaitingCard access=\{access\} \/>\s*<\/Suspense>/,
    "the rep's home streams the card under its own Suspense and never waits for it",
  );
  const cardSource = read("src/components/employee-portal/dashboards/rep-coaching-awaiting-card.tsx");
  assert.match(cardSource, /reports: await timedCard\("rep_coaching_awaiting", getRepCoachingAwaitingAcknowledgement\(access\)\)/);
  assert.match(cardSource, /if \(!card\) return null;/, "nothing waiting, no card");
  const service = read("src/lib/coaching/rep-development/service.ts");
  const body = service.slice(
    service.indexOf("export async function getRepCoachingAwaitingAcknowledgement"),
    service.indexOf("export async function getRegionOwedCoachingByManager"),
  );
  assert.match(body, /access\.role !== "Medical Rep" \|\| !canOpenRepDevelopment\(access\)\) return \[\];/, "for a Medical Rep whose door is open, and nobody else");
  assert.match(
    body,
    /\.eq\("rep_hr_id", repHrId\)\s*\.not\("shared_at", "is", null\)\s*\.is\("rep_acknowledged_at", null\)\s*\.is\("not_held_reason", null\)/,
    "his own shared reports he has not acknowledged, never a planned day that did not take place",
  );
}
