import assert from "node:assert/strict";

import { readdirSync, readFileSync } from "node:fs";

import { createAccessContext } from "../src/lib/auth/permissions.ts";
import type { MarketAwarenessApproverSlot } from "../src/lib/market-awareness/approvers.ts";
import {
  MARKET_AWARENESS_ACTIVITY_QUERY,
  marketAwarenessActivityHref,
  readActivityLink,
} from "../src/lib/market-awareness/links.ts";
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

  runEveryDoorOpensTheRequestTests(workspace);
}

/**
 * THE ROOT, not the third symptom (owner, 6 Dec 2026: "this is not the first time … fix it from the
 * root cause"). The buttons went missing for a decider on 9 Sep (the National Sales Managers), 4 Oct
 * (the CEO) and 6 Dec (the CEO), each time because a DOOR showed a request without its decision, and
 * each fix added a door to the one screen that had the buttons. The rule pinned here is the cure:
 * every door into a request — a sidebar page, a notification link — lands on a screen that draws the
 * one shared control, and a link that names a request opens THAT request.
 */
function runEveryDoorOpensTheRequestTests(workspace: string) {
  const id = "a994fd8e-dfb1-40e3-af84-5121cf7e2a46";

  // ── The link: one query name, one id shape ─────────────────────────────────────────────────────
  assert.equal(MARKET_AWARENESS_ACTIVITY_QUERY, "activity");
  assert.equal(readActivityLink(id), id);
  assert.equal(readActivityLink(` ${id.toUpperCase()} `), id, "an id is read case- and space-blind");
  assert.equal(readActivityLink([id, "other"]), id, "a repeated query reads its first value");
  for (const junk of [undefined, null, "", "MAW-20261124-652974CC", "1; drop table", `${id}x`]) {
    assert.equal(readActivityLink(junk), null, `"${String(junk)}" is not an activity id and opens the list`);
  }
  assert.equal(marketAwarenessActivityHref("/admin/market-awareness", id), `/admin/market-awareness?activity=${id}`);
  assert.equal(marketAwarenessActivityHref("/admin/market-awareness", null), "/admin/market-awareness");

  // ── Every notice links to a screen that draws the controls, and names its request through the helper
  const awarenessLib = readdirSync("src/lib/market-awareness")
    .filter((name) => name.endsWith(".ts"))
    .map((name) => [name, source(`src/lib/market-awareness/${name}`)] as const);
  let notices = 0;
  for (const [name, text] of awarenessLib) {
    for (const match of text.matchAll(/actionUrl:\s*([^,\n]+)/g)) {
      const value = match[1].trim();
      if (!/market-awareness/.test(value)) continue;
      notices += 1;
      assert.ok(
        value === `"/employee-portals/market-awareness/inbox"` ||
          value === `marketAwarenessActivityHref("/employee-portals/market-awareness"`,
        `${name}: a Market Awareness notice must open the inbox or ONE request through marketAwarenessActivityHref — found ${value}`,
      );
    }
    assert.ok(
      !/market-awareness\?activity=/.test(text),
      `${name}: never hand-write ?activity= — build it with marketAwarenessActivityHref so the pages can read it back`,
    );
  }
  assert.ok(notices >= 6, `expected the six Market Awareness notices, found ${notices}`);

  // ── Both pages read the link, carry it across the shell hop, and hand it to the workspace ─────────
  for (const [path, otherShell] of [
    ["app/(admin)/admin/market-awareness/page.tsx", "/employee-portals/market-awareness"],
    ["app/employee-portals/market-awareness/page.tsx", "/admin/market-awareness"],
  ] as const) {
    const page = source(path);
    assert.match(
      page,
      /const activityId = readActivityLink\(\(await searchParams\)\[MARKET_AWARENESS_ACTIVITY_QUERY\]\);/,
      `${path} must read the request a notification link names`,
    );
    // The admin page keeps its literal portal path (`${preservedQuery(...)}` appended), the shape
    // tests/portal-twin-forwarding.test.ts reads to keep the twin table honest; its preservedQuery is
    // still built by marketAwarenessActivityHref, so the link is written once either way.
    const carriesByHelper = page.includes(`redirect(marketAwarenessActivityHref("${otherShell}", activityId))`);
    const carriesByLiteralPath =
      page.includes(`redirect(\`${otherShell}\${preservedQuery(activityId)}\`)`) &&
      /function preservedQuery\(activityId: string \| null\) \{\s*return marketAwarenessActivityHref\("", activityId\);/.test(page);
    assert.ok(
      carriesByHelper || carriesByLiteralPath,
      `${path} must carry the request across the hop to the other shell — dropping it lands the CEO on the bare list`,
    );
    assert.match(page, /initialActivityId=\{activityId\}/, `${path} must hand the request to the workspace`);
  }

  // ── The workspace opens that request on its detail panel, which draws the controls ────────────────
  assert.match(
    workspace,
    /useState<string \| null>\(initialActivityId\)/,
    "the workspace must select the linked request on arrival",
  );
  assert.match(
    workspace,
    /useState<"request" \| "tracking">\(initialActivityId \? "tracking" : "request"\)/,
    "the workspace must open on the tab that shows the request's detail panel when a link names one",
  );
  assert.match(
    workspace,
    /\{selected \? <ActivitySummary activity=\{selected\} onChanged=\{onChanged\} \/> : null\}/,
    "the selected request is drawn by ActivitySummary — the panel pinned above to carry the controls",
  );

  // ── No fourth door: every page that shows awareness requests draws one of the two screens with buttons
  const pages = walk("app").filter((path) => /[\\/]page\.tsx$/.test(path));
  const awarenessPages = pages.filter((path) => /@\/components\/market-awareness\//.test(source(path)));
  assert.ok(awarenessPages.length >= 4, `expected the four Market Awareness pages, found ${awarenessPages.length}`);
  for (const path of awarenessPages) {
    const page = source(path);
    assert.ok(
      /<MarketAwarenessWorkspace\b/.test(page) || /<MarketAwarenessInbox\b/.test(page),
      `${path} shows Market Awareness requests but draws neither the workspace nor the inbox — the only two screens that carry the decision controls. A request shown anywhere else is a door without buttons.`,
    );
  }
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : walk(path);
    return [path];
  });
}
