import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

import { resolveStageLabel } from "../src/lib/vacation/approval-flow.ts";
import { vacationRequestStatusLabel } from "../src/lib/vacation/calculations.ts";
import { vacationReportStatusLabel } from "../src/lib/vacation/report-display.ts";
import { VACATION_STATUSES, type VacationRequestRecord } from "../src/lib/vacation/types.ts";

/**
 * A LEAVE REQUEST SENT BACK TO THE EMPLOYEE READ "REJECTED" ON THE VACATION REPORT (6 Dec 2026).
 *
 * The report page kept its own list of status names, written by hand, ending in `return "Rejected"`.
 * "returned" was never added to it, so wherever that list had the last word — the fallback of the
 * badge's stage label, and the Status column of the requests export — a request waiting for the
 * employee to edit and resubmit was shown as turned down. The same slip had been made once before in
 * the reader of stored statuses (normalizeVacationRequestStatus, VAC-0653, 2026-10-08).
 *
 * The words now come from the vacation domain: VACATION_STATUSES is the one list, and both labels the
 * page prints are functions in src/lib/vacation that this file EXECUTES. The last section reads the
 * page only to prove it calls them and keeps no list of its own.
 */

type ReportRow = Pick<VacationRequestRecord, "status" | "vacationType" | "managerName" | "managerDecision" | "hrDecision">;

function row(overrides: Partial<ReportRow>): ReportRow {
  return { hrDecision: null, managerDecision: null, managerName: null, status: "pending_manager", vacationType: "annual", ...overrides };
}

export function runVacationReturnedStatusLabelTests() {
  // ── 1. The plain name: the one list, and "returned" is in it ──────────────────────────────────────
  assert.equal(
    vacationRequestStatusLabel("returned"),
    "Returned to Employee",
    "HEADLINE: a request sent back to the employee is named Returned to Employee — the export printed Rejected",
  );
  assert.equal(
    vacationRequestStatusLabel("returned"),
    resolveStageLabel({ status: "returned", vacationType: "annual" }),
    "the report and the approval flow say the same words for a returned request",
  );
  for (const option of VACATION_STATUSES) {
    assert.equal(vacationRequestStatusLabel(option.value), option.label, `the status ${option.value} is named by its own row of the one list`);
    if (option.value !== "rejected") {
      assert.notEqual(vacationRequestStatusLabel(option.value), "Rejected", `only a rejected request is named Rejected, never ${option.value}`);
    }
  }
  assert.equal(vacationRequestStatusLabel("cancelled"), "Closed", "a request closed for someone who left is Closed, never a rejection");

  // ── 2. The badge's stage: every status with no stage wording of its own is named by the list ──────
  for (const vacationType of ["annual", "sick"] as const) {
    assert.equal(
      vacationReportStatusLabel(row({ status: "returned", vacationType })),
      "Returned to Employee",
      `HEADLINE: the report's badge for a returned ${vacationType} request reads Returned to Employee — it read Rejected`,
    );
  }
  for (const option of VACATION_STATUSES) {
    for (const vacationType of ["annual", "sick"] as const) {
      const shown = vacationReportStatusLabel(row({ status: option.value, vacationType }));
      if (option.value !== "rejected") {
        assert.ok(!shown.startsWith("Rejected"), `a ${vacationType} request that is ${option.value} is never shown as rejected (it read ${JSON.stringify(shown)})`);
      }
    }
  }
  assert.equal(vacationReportStatusLabel(row({ status: "cancelled" })), "Closed", "a closed request keeps its own name on the badge");
  assert.equal(vacationReportStatusLabel(row({ status: "needs_assignment" })), "Needs HR Assignment", "a request with no approver keeps its own name on the badge");

  // The stage wording the page printed before the move is unchanged, word for word.
  assert.equal(vacationReportStatusLabel(row({ managerName: "Stand-in Manager", status: "pending_manager" })), "Waiting for Stand-in Manager approval");
  assert.equal(vacationReportStatusLabel(row({ status: "pending_manager" })), "Waiting for management approval");
  assert.equal(vacationReportStatusLabel(row({ status: "pending_hr", vacationType: "annual" })), "Approved by Management - Pending HR Acknowledgement");
  assert.equal(vacationReportStatusLabel(row({ status: "pending_hr", vacationType: "sick" })), "Pending HR");
  assert.equal(vacationReportStatusLabel(row({ status: "approved", vacationType: "annual" })), "Recorded by HR");
  assert.equal(vacationReportStatusLabel(row({ status: "approved", vacationType: "sick" })), "Approved");
  assert.equal(vacationReportStatusLabel(row({ hrDecision: "rejected", status: "rejected" })), "Rejected by HR");
  assert.equal(vacationReportStatusLabel(row({ managerDecision: "rejected", managerName: "Stand-in Manager", status: "rejected" })), "Rejected by Stand-in Manager");
  assert.equal(vacationReportStatusLabel(row({ managerDecision: "rejected", status: "rejected" })), "Rejected by Management");
  assert.equal(vacationReportStatusLabel(row({ status: "rejected" })), "Rejected", "a rejection with no recorded decider is still a rejection");

  // ── 3. The page calls the domain and keeps no list of its own ─────────────────────────────────────
  const page = stripComments(readFileSync(new URL("../src/components/vacation/vacation-report.tsx", import.meta.url), "utf8"));
  assert.ok(
    page.includes("vacationRequestStatusLabel(r.status), paymentStatusLabel(r.paymentStatus),"),
    "the requests export prints its Status column through vacationRequestStatusLabel",
  );
  assert.equal(page.split("{vacationReportStatusLabel(").length - 1, 3, "the desktop row, the mobile card and the request panel all print vacationReportStatusLabel");
  assert.doesNotMatch(page, /function (?:statusLabel|dynamicStatusLabel)\(/, "the page declares no status-name function of its own: a hand-written list is how returned was left out");
  assert.doesNotMatch(page, /return "Rejected";/, "the page holds no fallback that names an unlisted status Rejected");
}
