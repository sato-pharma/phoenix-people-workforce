import assert from "node:assert/strict";

import { readFileSync } from "node:fs";

import { createAccessContext } from "../src/lib/auth/permissions.ts";
import type { MarketAwarenessApproverSlot } from "../src/lib/market-awareness/approvers.ts";
import type { MarketAwarenessStatus } from "../src/lib/market-awareness/types.ts";
import { viewerDecisionRights } from "../src/lib/market-awareness/workflow.ts";
import { stripComments } from "./support/comment-strip.ts";

function source(path: string): string {
  return stripComments(readFileSync(path, "utf8"));
}

function slot(overrides: Partial<MarketAwarenessApproverSlot>): MarketAwarenessApproverSlot {
  return {
    approverRole: "marketing_manager",
    assignedHrId: "A-9",
    assignedName: null,
    comment: null,
    decidedAt: null,
    decidedByHrId: null,
    decidedByName: null,
    decision: null,
    id: 1,
    isPrimaryLine: false,
    lineId: null,
    lineName: null,
    ...overrides,
  };
}

function activity(status: MarketAwarenessStatus, approvers: MarketAwarenessApproverSlot[]) {
  return { approvers, heldByHrId: null, managerHrId: null, status };
}

/**
 * The CEO must be able to answer a Market Awareness request FROM THE MARKET AWARENESS PAGE.
 *
 * Found 6 Dec 2026 (owner): the CEO opened Market Awareness, clicked the request the table marks
 * "With the CEO" (MAW-20261124-652974CC, both group approvals in), and the detail panel showed its
 * facts, its decision trail and its conversation — and no Approve, Return or Reject. The buttons
 * lived only inside the Awareness Inbox's card, so the screen naming him as the one it waits on
 * gave him no way to answer it. The server rule was right all along (`canDecideStep` clears the CEO
 * step on role); the panel simply never asked it.
 *
 * Two halves are pinned: the rule both screens read, by CALLING it, and the wiring that puts the
 * one shared control on the detail panel.
 */
export function runMarketAwarenessWorkspaceDecisionTests() {
  const ceo = createAccessContext({ hrId: "AA", role: "CEO" });
  const marketingManager = createAccessContext({ hrId: "A-9", role: "Marketing Manager" });
  const bothApproved = [
    slot({ decision: "approve" }),
    slot({ approverRole: "nsm", assignedHrId: "A-12", decision: "approve", id: 2, lineId: 2 }),
  ];

  // ── The rule: whose decision it is, per status ─────────────────────────────────────────────────
  assert.deepEqual(
    viewerDecisionRights({ access: ceo, activity: activity("pending_ceo", bothApproved), actorLineId: null }),
    { canDecide: true, canRelease: false },
    "a request waiting on the CEO is the CEO's to decide",
  );
  assert.deepEqual(
    viewerDecisionRights({
      access: ceo,
      activity: activity("pending_group", [slot({}), bothApproved[1]]),
      actorLineId: null,
    }),
    { canDecide: false, canRelease: false },
    "while the group still owes an answer the CEO is not offered the buttons — the group answers first",
  );
  assert.deepEqual(
    viewerDecisionRights({
      access: marketingManager,
      activity: activity("pending_group", [slot({}), bothApproved[1]]),
      actorLineId: null,
    }),
    { canDecide: true, canRelease: false },
    "the Marketing Manager answers his own open slot",
  );
  assert.equal(
    viewerDecisionRights({ access: marketingManager, activity: activity("pending_ceo", bothApproved), actorLineId: null })
      .canDecide,
    false,
    "the group never answers the CEO step",
  );
  assert.deepEqual(
    viewerDecisionRights({ access: ceo, activity: activity("on_hold", [slot({})]), actorLineId: null }),
    { canDecide: false, canRelease: true },
    "a held request offers the CEO the release, never a decision",
  );
  assert.deepEqual(
    viewerDecisionRights({ access: ceo, activity: activity("approved", bothApproved), actorLineId: null }),
    { canDecide: false, canRelease: false },
    "an answered request offers nobody anything",
  );

  // ── The server: the inbox and the activity route both read that one rule ───────────────────────
  const service = source("src/lib/market-awareness/service.ts");
  assert.match(
    service,
    /return \{ activity, \.\.\.viewerDecisionRights\(\{ access, actorLineId, activity \}\) \};/,
    "the inbox rows and the detail panel must take their flags from viewerDecisionRights, never a copy",
  );
  assert.match(
    service,
    /export async function getActivityForViewer\(/,
    "the detail panel's read must carry the viewer's decision rights",
  );
  const route = source("app/api/market-awareness/[activityId]/route.ts");
  assert.match(
    route,
    /\{ activity, canDecide, canRelease \} = await getActivityForViewer\(access, activityId\)/,
    "GET /api/market-awareness/:id must answer canDecide and canRelease beside the activity",
  );

  // ── The screens: ONE control, drawn by both ────────────────────────────────────────────────────
  const workspace = source("src/components/market-awareness/market-awareness-workspace.tsx");
  const summaryAt = workspace.indexOf("function ActivitySummary(");
  assert.ok(summaryAt > 0, "the workspace must still have its detail panel");
  const summary = workspace.slice(summaryAt, workspace.indexOf("\nfunction ", summaryAt + 10));
  assert.match(
    summary,
    /<MarketAwarenessDecisionControls\b/,
    "the Market Awareness detail panel must draw the decision controls — without them the CEO has no buttons there (the 6 Dec 2026 outage)",
  );
  assert.match(
    summary,
    /fetch\(`\/api\/market-awareness\/\$\{activity\.id\}`/,
    "the panel must ask the server whose decision it is, never decide it in the browser",
  );
  assert.match(
    summary,
    /canAmend=\{currentRights\.canDecide && activity\.status === "pending_ceo"\}/,
    "only the CEO step offers the amended amount on the panel, as on the inbox",
  );

  const inbox = source("src/components/market-awareness/market-awareness-inbox.tsx");
  assert.match(
    inbox,
    /<MarketAwarenessDecisionControls\b/,
    "the inbox card must draw the same shared controls, or the two screens drift into two sets of buttons",
  );
  assert.ok(
    !/Confirm reject/.test(inbox),
    "the inbox must not carry its own copy of the buttons beside the shared one",
  );

  const controls = source("src/components/market-awareness/market-awareness-decision.tsx");
  for (const label of ["Approve", "Return for changes", "Reject", "Confirm reject", "Put on hold", "Release the hold"]) {
    assert.ok(controls.includes(label), `the shared controls must offer "${label}"`);
  }
  assert.match(
    controls,
    /fetch\(`\/api\/market-awareness\/\$\{activityId\}\/decision`/,
    "a decision posts to the one decision route, which re-checks it",
  );
  assert.ok(!/\brounded(-|\b)/.test(controls), "square edges: the shared controls carry no rounded class");
}
