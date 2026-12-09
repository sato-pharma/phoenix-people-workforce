import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { deductionDisputeAwaitsHr } from "../src/lib/deductions/dispute-waiting.ts";
import { groupDeductionCommentThreads } from "../src/lib/deductions/portal.ts";
import { settledAtByEvents, type DisputeEventStamp } from "../src/lib/dispute-center/state.ts";
import type { DeductionsComment, DeductionsPortalLine } from "../src/lib/deductions/types.ts";

/**
 * The admin Disputes inbox (owner report, 2026-10-06: "I receive a comment on a deduction from
 * Dina Fadel, I can never reach it"). A deduction comment mailed HR a link to /admin/deductions,
 * but that workspace shows the current month's collection tabs and NO comment anywhere, so a
 * dispute was unreachable in-app. This pins the two load-bearing facts behind the fix:
 *
 *   1. groupDeductionCommentThreads turns newest-first comments into per-candidate threads,
 *      ordered by their newest comment, attaching each candidate's published line (a candidate with
 *      no ACTIVE line — withdrawn, "Do Not Take Action" — is dropped, owner 2026-10-08).
 *   2. the comment notification deep-links to the Disputes tab on the exact candidate, so the
 *      link opens on the dispute rather than the bare month workspace it used to.
 */

function comment(input: Partial<DeductionsComment> & { candidateId: string; createdAt: string; id: string }): DeductionsComment {
  return {
    authorHrId: "B-204",
    authorLoginId: "B-204",
    authorRole: "Medical Rep",
    body: "This deduction is wrong.",
    ...input,
  };
}

function line(candidateId: string, employeeName: string): DeductionsPortalLine {
  return {
    id: `line-${candidateId}`,
    summaryId: "pub-1",
    candidateId,
    decisionId: "dec-1",
    employeeCode: "B-204",
    employeeHrIdCompact: "b204",
    employeeName,
    monthKey: "2026-09",
    sourceModule: "DEDUCTIONS_MODULE",
    deductionType: "crm",
    payrollColumn: "crm",
    deductionUnit: "days",
    originalDeductionValue: 2,
    appliedDeductionValue: 2,
    appliedAmount: 480,
    dates: ["2026-09-03", "2026-09-04"],
    reason: null,
    hrNote: null,
    createdAt: "2026-10-01T00:00:00.000Z",
  };
}

export function runDeductionsDisputeThreadsTests() {
  // 1. Threads sort by newest comment, and a candidate's comments stay grouped newest-first.
  {
    const comments: DeductionsComment[] = [
      // Newest-first as the query returns them.
      comment({ id: "c-new", candidateId: "cand-A", createdAt: "2026-10-05T10:00:00.000Z", body: "latest on A" }),
      comment({ id: "c-B", candidateId: "cand-B", createdAt: "2026-10-04T09:00:00.000Z", body: "only on B" }),
      comment({ id: "c-old", candidateId: "cand-A", createdAt: "2026-10-01T08:00:00.000Z", body: "older on A" }),
    ];
    const lines = new Map<string, DeductionsPortalLine>([
      ["cand-A", line("cand-A", "Dina Fadel")],
      ["cand-B", line("cand-B", "Someone Else")],
    ]);

    const threads = groupDeductionCommentThreads(comments, lines);

    assert.equal(threads.length, 2, "one thread per candidate");
    assert.equal(threads[0].candidateId, "cand-A", "the thread with the newest comment comes first");
    assert.equal(threads[0].latestCommentAt, "2026-10-05T10:00:00.000Z");
    assert.deepEqual(
      threads[0].comments.map((c) => c.id),
      ["c-new", "c-old"],
      "a candidate's comments stay grouped, newest first",
    );
    assert.equal(threads[0].line?.employeeName, "Dina Fadel", "the published line is attached to its thread");
    assert.equal(threads[1].candidateId, "cand-B");
  }

  // 2. A comment on a deduction with no ACTIVE line (set to "Do Not Take Action" and withdrawn, owner
  //    2026-10-08) is not a dispute to work: it is dropped, and the other threads are untouched.
  {
    const comments = [
      comment({ id: "c-x", candidateId: "cand-gone", createdAt: "2026-10-02T00:00:00.000Z" }),
      comment({ id: "c-live", candidateId: "cand-live", createdAt: "2026-10-01T00:00:00.000Z" }),
    ];
    const threads = groupDeductionCommentThreads(comments, new Map([["cand-live", line("cand-live", "Live One")]]));
    assert.equal(threads.length, 1, "a comment on a withdrawn deduction is not listed");
    assert.equal(threads[0].candidateId, "cand-live", "the active deduction's thread stays");
  }

  // 2b. The badge counts the same set as the tab: it asks for the ACTIVE line of each candidate
  //     awaiting HR, so a withdrawn deduction cannot hold it up.
  {
    const source = readFileSync(new URL("../src/lib/deductions/comments.ts", import.meta.url), "utf8");
    const start = source.indexOf("export async function countOpenDeductionsDisputes(");
    assert.ok(start > -1, "countOpenDeductionsDisputes must exist");
    assert.match(
      source.slice(start),
      /deductions_publication_lines[\s\S]*?\.eq\("line_status", "active"\)/,
      "the badge must count only disputes whose deduction still has an active line",
    );
  }

  // 3. The notification deep-links to the Disputes tab on the exact candidate — the whole point of
  //    the fix. A source-contract check: the string is what makes a dispute reachable in-app.
  {
    const source = readFileSync(new URL("../src/lib/deductions/comments.ts", import.meta.url), "utf8");
    assert.match(
      source,
      /tab=disputes&candidate=\$\{encodeURIComponent\(input\.candidateId\)\}/,
      "the deduction-comment notification must deep-link to the Disputes tab on the candidate",
    );
    assert.doesNotMatch(
      source,
      /actionUrl: "\/admin\/deductions",/,
      "the bare /admin/deductions link is what left the comment unreachable — it must not return",
    );
  }

  // 4. The admin page reads tab/candidate from the URL and feeds the workspace, so the deep link
  //    actually opens the tab rather than being ignored.
  {
    const source = readFileSync(
      new URL("../app/(admin)/admin/deductions/page.tsx", import.meta.url),
      "utf8",
    );
    assert.match(source, /tabParam === "disputes" \? "disputes" : undefined/, "page must pass initialTab from ?tab");
    assert.match(source, /highlightCandidateId=\{candidateParam\}/, "page must pass the candidate to highlight");
  }

  // 5. The HR reply path — the other side of the conversation (owner, 2026-10-06). Source-contract:
  //    the admin POST handler must be CSRF-guarded and call addDeductionsReply, which gates on the
  //    Super-Admin decision actor ("keep replies super-admin only"); the reply goes TO the employee.
  {
    const route = readFileSync(
      new URL("../app/api/admin/deductions/comments/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(route, /export async function POST/, "the admin comments route must accept a reply (POST)");
    assert.match(route, /assertSameOriginMutation\(request\)/, "the reply POST must be CSRF-guarded");
    assert.match(route, /addDeductionsReply\(/, "the reply POST must call addDeductionsReply");

    const comments = readFileSync(new URL("../src/lib/deductions/comments.ts", import.meta.url), "utf8");
    assert.match(
      comments,
      /export async function addDeductionsReply[\s\S]*?assertDeductionsDecisionActor\(input\.access\)/,
      "addDeductionsReply must gate on the Super-Admin decision actor — replies are super-admin only",
    );
    assert.doesNotMatch(
      comments,
      /export async function addDeductionsReply[\s\S]*?assertDeductionsReadActor\(input\.access\)/,
      "a reply must NOT fall back to the company-wide read actor — CEO and HR Operations cannot reply",
    );
    assert.match(
      comments,
      /actionUrl: "\/employee-portals\/deductions"/,
      "an HR reply must be delivered to the employee's own portal deductions page",
    );
    assert.match(
      comments,
      /submitterHrId: employeeHrId/,
      "the reply's To is the employee — the thread owner — not HR",
    );
  }

  // 6. The reply box renders for the Super Admin only — the page passes canReply=canDecide, and the
  //    tab hides the form otherwise, matching the server gate.
  {
    const source = readFileSync(
      new URL("../src/components/admin/deductions-workspace.tsx", import.meta.url),
      "utf8",
    );
    assert.match(source, /<DisputesTab canReply=\{canDecide\}/, "the reply box must be gated on canDecide (Super Admin)");
  }

  // 7. A DECISION ANSWERS A DISPUTE (owner, 2026-12-09: "in deduction disputes I responded and is
  //    still appearing the dispute"). He had REJECTED Toka Zaki's November dispute from the card at
  //    01:58 Cairo; accept, reduce and reject write a `dispute_case_events` row and no line in the
  //    conversation, and both the tab and the sidebar badge judged "waiting" from the conversation
  //    alone — so the card stayed under "Waiting for reply" and the badge stayed lit. A second dispute
  //    he had rejected 17 days earlier was still there too.
  {
    const asked = "2026-12-08T22:14:01.000Z"; // the employee's line
    const decided = "2026-12-08T23:58:18.000Z"; // his rejection

    // 7a. The rule the tab and the badge share.
    assert.equal(
      deductionDisputeAwaitsHr({ newestLineAt: asked, newestLineFromEmployee: true, settledAt: null }),
      true,
      "an employee's line nobody has answered is waiting",
    );
    assert.equal(
      deductionDisputeAwaitsHr({ newestLineAt: asked, newestLineFromEmployee: true, settledAt: decided }),
      false,
      "RED a dispute he decided AFTER the employee's newest line is answered — it must not read as waiting for a reply",
    );
    assert.equal(
      deductionDisputeAwaitsHr({ newestLineAt: "2026-12-09T08:00:00.000Z", newestLineFromEmployee: true, settledAt: decided }),
      true,
      "a line the employee writes after the decision is a new word nobody has answered",
    );
    assert.equal(
      deductionDisputeAwaitsHr({ newestLineAt: asked, newestLineFromEmployee: false, settledAt: null }),
      false,
      "a thread HR spoke last on is answered, decision or not",
    );
    assert.equal(
      deductionDisputeAwaitsHr({ newestLineAt: "not a time", newestLineFromEmployee: true, settledAt: decided }),
      true,
      "a line with no readable time is never hidden behind a decision",
    );

    // 7b. When a decision still stands, read off the events alone.
    const stamp = (eventType: DisputeEventStamp["eventType"], createdAt: string): DisputeEventStamp => ({ createdAt, eventType });
    const later = "2026-12-09T09:00:00.000Z";
    const latest = "2026-12-09T10:00:00.000Z";
    assert.equal(settledAtByEvents([]), null, "no decision, nothing settled");
    assert.equal(settledAtByEvents([stamp("decided", decided)]), decided, "a decision with nothing after it stands, at its own time");
    assert.equal(
      settledAtByEvents([stamp("refund_recommended", decided), stamp("decided", decided)]),
      decided,
      "an accept writes its refund beside the decision — still settled",
    );
    assert.equal(
      settledAtByEvents([stamp("decided", decided), stamp("reopened", later)]),
      null,
      "a reopened case is open again, so it waits",
    );
    assert.equal(
      settledAtByEvents([stamp("decided", decided), stamp("reopen_requested", later)]),
      null,
      "a reopen request is the employee asking again — it waits for his answer",
    );
    assert.equal(
      settledAtByEvents([stamp("decided", decided), stamp("reopen_requested", later), stamp("reopen_declined", latest)]),
      latest,
      "a declined request settles it again, at the time he declined",
    );
    assert.equal(
      settledAtByEvents([stamp("decided", decided), stamp("reopened", later), stamp("decided", latest)]),
      latest,
      "a second decision after a reopen settles it at the second decision",
    );
    assert.equal(
      settledAtByEvents([stamp("decided", decided), stamp("decision_interrupted", later)]),
      null,
      "a half-finished decision needs attention — never read as settled",
    );

    // 7c. Both readers ask that one rule, and the tab's thread carries the time.
    const tab = readFileSync(new URL("../src/components/admin/deductions-disputes-tab.tsx", import.meta.url), "utf8");
    const waitingBody = tab.slice(tab.indexOf("function isWaiting("), tab.indexOf("function wholeDaysSince("));
    assert.match(waitingBody, /deductionDisputeAwaitsHr\(/, "the tab's waiting test is the shared rule");
    assert.match(waitingBody, /settledAt: thread\.settledAt/, "RED the tab must hand the rule the decision's time, or a rejected dispute waits for ever");

    const comments = readFileSync(new URL("../src/lib/deductions/comments.ts", import.meta.url), "utf8");
    const badge = comments.slice(comments.indexOf("export async function countOpenDeductionsDisputes("));
    assert.match(badge, /listCaseSettledAt\("deduction"/, "RED the badge must read which disputes a decision answered");
    assert.match(badge, /deductionDisputeAwaitsHr\(/, "the badge's waiting test is the shared rule");

    const portal = readFileSync(new URL("../src/lib/deductions/portal.ts", import.meta.url), "utf8");
    assert.match(portal, /listCaseSettledAt\("deduction", candidateIds\)/, "the inbox read loads each dispute's standing decision");
    assert.match(portal, /settledAt: settledAtByCandidate\.get\(thread\.candidateId\) \?\? null/, "and puts it on the thread the tab reads");

    // 7d. The tab opens on what is waiting — never on everything because nothing is waiting, which is
    //     how a decided dispute was the first thing he met again.
    assert.match(
      tab,
      /const activeFilter: Filter = filter \?\? \(highlightCandidateId \? "all" : "waiting"\);/,
      "the default view is the waiting one; a deep link alone opens on everything",
    );
  }
}
