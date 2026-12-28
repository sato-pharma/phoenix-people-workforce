import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { writesFieldCoachingReports } from "../src/lib/coaching/rep-development/access.ts";
import {
  buildMyCoachingReports,
  MY_COACHING_REPORTS_PORTAL_PATH,
  type MyCoachingReportFacts,
} from "../src/lib/coaching/rep-development/my-reports.ts";
import { resolveEmployeePortalNavVisibility } from "../src/lib/employee-portal/navigation.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * My Coaching Reports (owner, 28 Dec 2026): the Field Coaching Reports the viewer wrote, submitted or not,
 * and who has acknowledged each. What this pins:
 *
 *   1. a draft and an owed day are "not submitted", a shared report is "pending" on the NEXT person of the
 *      chain and since the step before it, and only the second line's signature makes it "acknowledged";
 *   2. a draft of an owed day is listed once, a reason owed is no report, a day not held is in no group;
 *   3. pending reads the oldest first, acknowledged the newest first;
 *   4. the row and the page are for the District Manager and the Training Manager, and nobody else.
 */

function facts(overrides: Partial<MyCoachingReportFacts>): MyCoachingReportFacts {
  return {
    repAcknowledgedAt: null,
    repHrId: "CN-0013",
    repName: "Ahmed Ali",
    reportId: "r1",
    secondLineAcknowledgedAt: null,
    secondLineName: "Mona Samir",
    sharedAt: "2026-12-16T10:00:00Z",
    status: "shared",
    trainingManagerAcknowledgedAt: null,
    visitDate: "2026-12-16",
    ...overrides,
  };
}

const today = "2026-12-28";
const build = (reports: MyCoachingReportFacts[], owedDays: Parameters<typeof buildMyCoachingReports>[0]["owedDays"] = []) =>
  buildMyCoachingReports({ owedDays, reports, today });

export function runRepDevelopmentMyReportsTests() {
  // 1. Each step of the chain, and who it waits for.
  const shared = build([facts({})]).rows[0];
  assert.equal(shared.group, "pending");
  assert.equal(shared.statusLine, "Waiting for Ahmed Ali");
  assert.equal(shared.waitingDays, 12, "it waits on the rep from the day it was shared");
  assert.equal(shared.submittedDay, "2026-12-16");
  assert.deepEqual(shared.steps.map((step) => step.state), ["waiting", "later", "later"]);
  assert.equal(shared.href, "/employee-portals/rep-development/CN-0013?year=2026&report=r1", "the row opens that very report");

  const atTrainingManager = build([facts({ repAcknowledgedAt: "2026-12-18T23:30:00Z", status: "waitingForTrainingManager" })]).rows[0];
  assert.equal(atTrainingManager.statusLine, "Waiting for the Training Manager");
  assert.equal(atTrainingManager.steps[0].day, "2026-12-19", "a signature is dated on its Cairo day");
  assert.equal(atTrainingManager.waitingDays, 9, "and the wait starts from the rep's acknowledgement, not the share");

  const signedTwice = { repAcknowledgedAt: "2026-12-18T10:00:00Z", trainingManagerAcknowledgedAt: "2026-12-27T10:00:00Z" };
  const atSecondLine = build([facts({ ...signedTwice, status: "waitingForSecondLine" })]).rows[0];
  assert.equal(atSecondLine.statusLine, "Waiting for Mona Samir");
  assert.equal(atSecondLine.waitingDays, 1);
  assert.match(build([facts({ ...signedTwice, secondLineName: null, status: "waitingForSecondLine" })]).rows[0].statusLine, /seat is vacant/);

  const done = build([facts({ ...signedTwice, secondLineAcknowledgedAt: "2026-12-28T08:00:00Z", status: "completed" })]).rows[0];
  assert.equal(done.group, "acknowledged");
  assert.equal(done.waitingDays, null);
  assert.deepEqual(done.steps.map((step) => step.state), ["done", "done", "done"]);

  const draft = build([facts({ sharedAt: null, status: "draft" })]).rows[0];
  assert.equal(draft.group, "notSubmitted");
  assert.equal(draft.submittedDay, null);

  // 2. Owed days.
  const owed = { date: "2027-01-02", draftReportId: null, kind: "report", kindLabel: "Write the report", repHrId: "CN-0013", repName: "Ahmed Ali" };
  const list = build(
    [facts({ reportId: "d1", sharedAt: null, status: "draft", visitDate: "2027-01-03" }), facts({ reportId: "n1", status: "notHeld" })],
    [owed, { ...owed, date: "2027-01-03", draftReportId: "d1" }, { ...owed, date: "2027-01-04", kind: "reason" }],
  );
  assert.deepEqual(list.counts, { acknowledged: 0, notSubmitted: 2, pending: 0 });
  assert.deepEqual(list.rows.map((row) => row.key), ["owed|CN-0013|2027-01-02", "d1"]);
  assert.equal(list.rows[0].href, "/employee-portals/rep-development/CN-0013?report=new&date=2027-01-02", "an owed day opens a new report on that day");

  // 3. Order: to do, pending oldest first, acknowledged newest first.
  const completed = { ...signedTwice, secondLineAcknowledgedAt: "2026-12-28T08:00:00Z", status: "completed" as const };
  assert.deepEqual(
    build([
      facts({ ...completed, reportId: "old-done", visitDate: "2026-12-10" }),
      facts({ reportId: "new-pending", visitDate: "2026-12-20" }),
      facts({ ...completed, reportId: "new-done", visitDate: "2026-12-15" }),
      facts({ reportId: "old-pending", visitDate: "2026-12-12" }),
      facts({ reportId: "draft", sharedAt: null, status: "draft", visitDate: "2026-12-22" }),
    ]).rows.map((row) => row.key),
    ["draft", "old-pending", "new-pending", "new-done", "old-done"],
  );

  // 4. Who has it: the menu row and the gate give the same answer.
  for (const [role, expected] of [
    ["District Manager", true],
    ["Training Manager", true],
    ["Regional Manager", false],
    ["National Sales Manager", false],
    ["Medical Rep", false],
    ["Product Manager", false],
  ] as const) {
    assert.equal(writesFieldCoachingReports({ hrId: "OF-0099", role }), expected, `${role}: the page`);
    assert.equal(Boolean(resolveEmployeePortalNavVisibility(role, role).showWrittenCoachingReportsTab), expected, `${role}: the menu row`);
  }
  assert.equal(writesFieldCoachingReports({ hrId: null, role: "Training Manager" }), false, "a login with no employee record wrote nothing");

  const page = stripComments(readFileSync(`app${MY_COACHING_REPORTS_PORTAL_PATH}/page.tsx`, "utf8"));
  assert.match(page, /!writesFieldCoachingReports\(access\)/, "the page asks the gate itself");
  const service = stripComments(readFileSync("src/lib/coaching/rep-development/service.ts", "utf8"));
  const reader = service.slice(service.indexOf("export async function getMyCoachingReports"), service.indexOf("export type RegionOwedManager"));
  assert.match(reader, /if \(!writesFieldCoachingReports\(access\)\) forbidden/);
  assert.match(reader, /\.eq\("coach_hr_id", coachHrId\)/, "only the viewer's own reports are read");
}
