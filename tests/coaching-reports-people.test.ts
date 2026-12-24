import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isActiveMedicalRep } from "../src/lib/coaching/analytics.ts";
import { buildCoachingAnalyticsFilterOptions } from "../src/lib/coaching/analytics-options.ts";
import { archivedRepName, archivedRepPlace, archivedScoreText } from "../src/lib/coaching/archived-display.ts";
import {
  buildCoachingReportsFilterOptions,
  coachingAcknowledgementNote,
  filterCoachingReportsByPeople,
  parseCoachingReportPeople,
  storedZonesForFilter,
} from "../src/lib/coaching/report-people.ts";
import type { CoachingReportSummaryRow } from "../src/lib/coaching/types.ts";
import type { EmployeeDirectoryRow } from "../src/lib/employees/employee-directory.ts";
import { stripComments } from "./support/comment-strip.ts";

// Owner, 15 Dec 2026, about the Training Manager's Field Coaching page: "Resignations appear and many
// issues are appearing here." 63 of the 122 old reports belong to reps who have left and nothing marked
// them, because the list read the staff directory without its leavers.

function read(path: string) {
  return stripComments(readFileSync(new URL(path, import.meta.url), "utf8"));
}

function report(overrides: Partial<CoachingReportSummaryRow>): CoachingReportSummaryRow {
  return {
    acknowledged: false,
    areaId: 1,
    areaName: "Area One",
    coachHrId: "ZZ-1",
    coachName: "Coach One",
    coachingYear: 2026,
    lineId: 1,
    lineName: "Line One",
    medicalRepHrId: "ZZ-2",
    medicalRepName: "Rep Current",
    status: "submitted",
    teamId: null,
    teamName: null,
    ...overrides,
  } as CoachingReportSummaryRow;
}

export function runCoachingReportsPeopleTests() {
  const current = report({});
  const left = report({ coachingYear: 2025, medicalRepHrId: "ZZ-3", medicalRepLeft: true, medicalRepName: "Rep Gone" });
  const rows = [current, left];

  // The cut, and a caller that did not ask for one.
  assert.deepEqual(filterCoachingReportsByPeople(rows, "current"), [current]);
  assert.deepEqual(filterCoachingReportsByPeople(rows, "left"), [left]);
  assert.deepEqual(filterCoachingReportsByPeople(rows, "all"), rows);
  assert.equal(parseCoachingReportPeople(undefined), "all", "a caller that did not ask for a cut never gets one");
  assert.equal(parseCoachingReportPeople("nonsense"), "all");

  // The filters: only people who have a report, leavers known as such, the years of every report.
  const options = buildCoachingReportsFilterOptions(rows);
  assert.deepEqual(options.medicalReps.map((option) => [option.value, option.left]), [["ZZ-2", false], ["ZZ-3", true]]);
  assert.deepEqual(options.years.map((option) => option.value), ["2026", "2025"]);
  assert.equal(options.leftReportCount, 1);

  // Critical Red is shown to people as the Red Zone, so the Red Zone filter brings both.
  assert.deepEqual(storedZonesForFilter("red_zone"), ["red_zone", "critical_red"]);
  assert.deepEqual(storedZonesForFilter("yellow_zone"), ["yellow_zone"]);

  // Someone who has left can never acknowledge, so it is not "pending" for ever.
  assert.equal(coachingAcknowledgementNote(left), "Left before acknowledging");
  assert.equal(coachingAcknowledgementNote(current), "Not acknowledged yet");
  assert.equal(coachingAcknowledgementNote(report({ status: "draft" })), null);

  // The analytics page's Medical Rep filter: reps only, never the office staff.
  const employee = (hrId: string, title: string) =>
    ({ displayName: hrId, employmentStatus: "active", hrId, positionTitle: title }) as unknown as EmployeeDirectoryRow;
  const rep = employee("ZZ-4", "Medical Representative");
  const office = employee("ZZ-5", "Accountant");
  assert.equal(isActiveMedicalRep(rep), true, "the fixture must read as a rep or the next assertion proves nothing");
  const analytics = buildCoachingAnalyticsFilterOptions([left], [], [rep, office]);
  assert.deepEqual(analytics.medicalReps.map((option) => option.value).sort(), ["ZZ-3", "ZZ-4"]);
  assert.match(analytics.medicalReps.find((option) => option.value === "ZZ-3")?.label ?? "", /· Left$/);

  // 58 of the 69 archived sheets carry an area and a grade where a name belongs.
  const nameless = { rep_name: "( Behira 2 )", source_name: "( Behira 2 )", territory: null };
  assert.equal(archivedRepName(nameless), null, "an area is never shown as a person");
  assert.equal(archivedRepPlace(nameless), "Behira 2");
  assert.equal(archivedRepName({ rep_name: null, source_name: "( Bani Sweif / F)" }), null);
  assert.equal(archivedRepPlace({ rep_name: null, source_name: "( Bani Sweif / F)", territory: null }), "Bani Sweif");
  assert.equal(archivedRepName({ rep_name: "First.Last", source_name: "First.Last ( Area / F )" }), "First Last");
  assert.equal(archivedScoreText({ overall_score: "0", scores: { a: 0 } }), "Not scored");
  assert.equal(archivedScoreText({ overall_score: "80", scores: {} }), "80/100");
  assert.equal(archivedScoreText({ overall_score: null, scores: { a: 3, b: 4 } }), "7/100");

  // On a phone the archived sheets are cards: in a table the notes, their whole point, had one word to a line
  // and 69 sheets ran 21,000 px down (24 Dec 2026). PagedRows draws the table from a laptop up, 25 to a page.
  const archivedList = stripComments(read("../src/components/coaching/coaching-archived-list.tsx"));
  assert.match(archivedList, /<PagedRows\b[\s\S]*card: <PhoneCard/, "a phone reads the archived evaluations as cards");
  assert.doesNotMatch(archivedList, /<table\b/, "and never as a table of its own");

  // The wiring. The list reads leavers too, or nobody can be marked.
  const service = read("../src/lib/coaching/service.ts");
  const list = service.slice(service.indexOf("export async function getCoachingReports("));
  const listBody = list.slice(0, list.indexOf("\nexport ", 1));
  assert.match(listBody, /getEmployeeDirectoryRows\(\{ includeInactive: true \}\)/);
  assert.match(listBody, /filterCoachingReportsByPeople\(/);
  assert.match(listBody, /\.in\("performance_zone", storedZonesForFilter\(/);

  for (const page of [
    "../app/employee-portals/training-manager/field-coaching/page.tsx",
    "../app/(admin)/coaching/page.tsx",
  ]) {
    assert.match(
      read(page),
      /initialReports=\{filterCoachingReportsByPeople\(reports, defaultCoachingReportPeople\)\}/,
      `${page} must open on the reps who work here now`,
    );
  }

  const center = read("../src/components/coaching/coaching-reports-center.tsx");
  assert.match(center, /buildExportParams\(appliedFilters, /, "the export holds the reports on screen");
  assert.doesNotMatch(center, /value: "critical_red"/, "Critical Red is never a choice apart from the Red Zone");
}
