import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { resubmittedLeaveTellsHr, resubmittedLeaveThirdManager, sickLeaveTurnForViewer } from "../src/lib/vacation/approval-flow.ts";
import { evidenceReviewNotice } from "../src/lib/vacation/evidence-review-notice.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * 2026-10-28: a sick leave filed on 27 Oct (B-120, CNS) could not be found in HR's
 * approvals list, and one filed on 3 Oct had sat there unseen for 25 days. Sick leave runs on the
 * legacy PARALLEL flow — the managers and HR decide side by side and the status stays
 * `pending_manager` until the last of them does — but the hub read HR's turn as `pending_hr`, a
 * status a sick leave never reaches. Its detail page was read-only for the same reason, so even the
 * direct link had nothing to press.
 *
 * The turn is now read from the pending approval steps by the rule the server applies when the
 * decision is posted. The rule is pure and driven here; the wiring is pinned at source level, since
 * this suite runs with production credentials and driving the hub would read live leave requests.
 */
export function runSickLeaveReachesHrApprovalsTests() {
  // ── The rule ────────────────────────────────────────────────────────────────
  const managerPending = { matchesViewer: false, stepKey: "direct_manager" as const };
  const hrPendingOther = { matchesViewer: false, stepKey: "hr" as const };

  assert.equal(
    sickLeaveTurnForViewer({ isHrActor: true, pendingSteps: [managerPending, hrPendingOther] }),
    "hr",
    "HR sees a sick leave the day it is filed — the manager's step still pending does not hide HR's",
  );
  assert.equal(
    sickLeaveTurnForViewer({ isHrActor: true, pendingSteps: [{ matchesViewer: false, stepKey: "manager_of_manager" }, hrPendingOther] }),
    "hr",
    "the 3 Oct case: direct manager done, manager's manager and HR still pending — HR's turn",
  );
  assert.equal(
    sickLeaveTurnForViewer({ isHrActor: true, pendingSteps: [managerPending] }),
    null,
    "once HR has decided (no pending HR step), it is no longer HR's to decide",
  );
  assert.equal(
    sickLeaveTurnForViewer({ isHrActor: false, pendingSteps: [{ matchesViewer: true, stepKey: "direct_manager" }, hrPendingOther] }),
    "management",
    "the direct manager's own pending step is a management turn",
  );
  assert.equal(
    sickLeaveTurnForViewer({ isHrActor: false, pendingSteps: [{ matchesViewer: true, stepKey: "manager_of_manager" }, hrPendingOther] }),
    "management",
    "the manager's manager decides a sick leave too — the old check looked only at the direct manager",
  );
  assert.equal(
    sickLeaveTurnForViewer({ isHrActor: false, pendingSteps: [managerPending, hrPendingOther] }),
    null,
    "a manager with no pending step of their own has no turn, and a non-HR viewer never takes HR's step",
  );
  assert.equal(
    sickLeaveTurnForViewer({ isHrActor: true, pendingSteps: [{ matchesViewer: true, stepKey: "direct_manager" }, hrPendingOther] }),
    "management",
    "an HR actor who is also the direct manager decides as the manager first, as the server does",
  );

  // ── The wiring ──────────────────────────────────────────────────────────────
  const HUB = "src/lib/approvals-hub/service.ts";
  const hub = stripComments(readFileSync(new URL(`../${HUB}`, import.meta.url), "utf8"));
  const bodyOf = (signature: string) => {
    const start = hub.indexOf(signature);
    assert.ok(start >= 0, `${signature} not found in ${HUB}`);
    const end = hub.indexOf("\n}\n", start);
    return hub.slice(start, end < 0 ? undefined : end);
  };

  const partition = bodyOf("async function partitionVacationApprovals(");
  assert.ok(
    partition.includes("getSickLeaveTurnsForViewer(access, sickCandidates, stepsByRequest)"),
    "the list and the badge read the sick-leave turn from the pending steps",
  );
  assert.ok(
    !/status\s*===\s*"pending_hr"/.test(partition),
    "a sick leave never reaches pending_hr — reading HR's turn from it hid every sick leave from HR",
  );

  const detail = bodyOf("export async function getVacationApprovalDetail(");
  assert.ok(
    /getSickLeaveTurnsForViewer\(access, \[record\]\)/.test(detail),
    "the detail page asks whose turn the sick leave is before falling to read-only",
  );
  assert.ok(
    detail.indexOf("getSickLeaveTurnsForViewer(") < detail.indexOf("readOnlyReasonForStatus("),
    "the sick-leave turn is decided before the read-only branch",
  );

  // ── Accepting the note says so, and says the leave is not approved (owner, 26 Dec 2026) ──
  const accepted = evidenceReviewNotice({ evidenceType: "sick", nextStep: "acknowledge", status: "accepted" });
  assert.equal(accepted?.tone, "accepted");
  assert.match(accepted?.text ?? "", /^Sick note accepted\. The leave is not approved yet: press “Acknowledge as HR”/, "accepting the note is confirmed, with the press that is left");
  assert.equal(evidenceReviewNotice({ evidenceType: "sick", nextStep: null, status: "accepted" })?.text, "Sick note accepted.", "once HR has decided, no press is asked for");
  assert.match(evidenceReviewNotice({ evidenceType: "compensatory", nextStep: "after_managers", status: "accepted" })?.text ?? "", /^Event document accepted\..*when the managers have approved/);
  assert.match(evidenceReviewNotice({ evidenceType: "sick", nextStep: "acknowledge", status: "rejected" })?.text ?? "", /^Sick note rejected\. The leave itself is still open/);
  assert.equal(evidenceReviewNotice({ evidenceType: "sick", nextStep: "acknowledge", status: "pending" }), null, "nothing pressed, nothing said");
  const evidencePanel = stripComments(readFileSync(new URL("../src/components/approvals-hub/vacation-evidence-review.tsx", import.meta.url), "utf8"));
  assert.match(evidencePanel, /evidenceReviewNotice\(\{ evidenceType, nextStep, status \}\)/, "the panel draws the notice from the status it just saved");
  assert.match(evidencePanel, /\{notice\.text\}/, "the notice is on the page");
  assert.match(detail, /readOnlyReasonForStatus\(record\.status, viewerApproved\)/, "an approver who has approved is never told it is not his turn yet");

  // ── A returned leave that comes back (26 Dec 2026, VAC-1046) ─────────────────
  const steps = (hr: string) => [
    { status: "approved", stepKey: "direct_manager" as const },
    { status: "pending", stepKey: "manager_of_manager" as const },
    { status: hr, stepKey: "hr" as const },
  ];
  const tellsHr = (vacationType: "annual" | "sick", hr: string, datesChanged = false, nextStatus: "pending_hr" | "pending_manager" = "pending_manager") =>
    resubmittedLeaveTellsHr({ datesChanged, nextStatus, steps: steps(hr), vacationType });
  assert.equal(tellsHr("sick", "pending"), true, "HR decides a sick leave beside the managers, so HR is told it came back");
  assert.equal(tellsHr("sick", "approved"), false, "HR has already decided and the dates stand: nothing to tell HR");
  assert.equal(tellsHr("sick", "approved", true), true, "changed dates reopen HR's step, so HR is told");
  assert.equal(tellsHr("annual", "pending"), false, "an annual leave still on the managers is not HR's turn yet");
  assert.equal(tellsHr("annual", "pending", false, "pending_hr"), true, "an annual leave back at HR tells HR, as before");

  // The third manager is on his step alone, never on the request row, so the step says when to tell him.
  const tellsThird = (vacationType: "annual" | "sick", second: string, third: string, datesChanged = false) =>
    resubmittedLeaveThirdManager({
      datesChanged,
      steps: [
        { approverHrId: "DM-7", status: "approved", stepKey: "direct_manager" },
        { approverHrId: "RM-8", status: second, stepKey: "manager_of_manager" },
        { approverHrId: "NSM-9", status: third, stepKey: "manager_level_3" },
        { approverHrId: "B-10", status: "pending", stepKey: "hr" },
      ],
      vacationType,
    });
  assert.equal(tellsThird("annual", "approved", "pending"), "NSM-9", "both managers below him have approved: it is his turn");
  assert.equal(tellsThird("annual", "pending", "pending"), null, "an annual leave still with the manager below him is not his yet");
  assert.equal(tellsThird("annual", "approved", "pending", true), null, "changed dates start again at the first manager");
  assert.equal(tellsThird("sick", "pending", "pending"), "NSM-9", "a sick leave's approvers decide side by side, so he is told at once");
  assert.equal(tellsThird("sick", "pending", "approved"), null, "he has already approved these dates");
  assert.equal(tellsThird("sick", "pending", "approved", true), "NSM-9", "changed dates reopen his step");

  const service = stripComments(readFileSync(new URL("../src/lib/vacation/service.ts", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const functionBody = (signature: string) => {
    const start = service.indexOf(signature);
    assert.ok(start >= 0, `${signature} not found in the vacation service`);
    return service.slice(start, service.indexOf("\n}\n", start));
  };
  const resubmit = functionBody("export async function resubmitVacationRequest(");
  assert.match(resubmit, /resubmittedLeaveTellsHr\(\{[\s\S]*managerOfManagerHrId, \.\.\.hrReviewerIds\]/, "the resubmit notice adds HR to the managers");
  // A stored notice is never sent twice under one key, so each round carries its own time.
  assert.match(functionBody("async function notifyRecipients("), /input\.round \? /, "the notice key carries the round");
  assert.equal(resubmit.match(/round: now,/g)?.length, 2, "a second resubmission reaches the approvers and the employee again");
  assert.equal(
    functionBody("async function returnVacationToEmployee(").match(/round: now,/g)?.length,
    2,
    "a second return reaches the employee and HR again",
  );
}
