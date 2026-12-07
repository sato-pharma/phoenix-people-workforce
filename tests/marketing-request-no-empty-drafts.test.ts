import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The Create form submits a new request straight into the approval chain (createMarketingRequestDraft writes
// pending_approval in the same call), so on 7 Dec 2026 production held no `draft` row and the page's Drafts
// tile, Draft ROI Health bar, Draft Rows card and Drafts list were always empty or zero. The owner had them
// removed ("Remove the empty Drafts parts"). A draft can still arrive from the ROI sheet import, which maps a
// blank status to `draft`, so the Tracking tab keeps the Drafts list, shown only when one exists.

const SCREEN = "src/components/employee-portal/marketing-request-drafts.tsx";

function testTheAlwaysEmptyDraftPartsAreGone() {
  const screen = readFileSync(SCREEN, "utf8");
  assert.doesNotMatch(screen, /label="Drafts"/, "the first metric tile must not count drafts again");
  assert.match(
    screen,
    /label="In approval"\s+value=\{workspace\.inApproval\.length\}/,
    "the first metric tile counts the requests waiting in approval, which is where a new request goes",
  );
  assert.doesNotMatch(screen, /Draft Rows/, "the Draft Rows card must not come back");
  assert.doesNotMatch(screen, /Draft ROI Health/, "the Draft ROI Health bar must not come back");
  assert.doesNotMatch(screen, /function (DraftStatusBar|CostSparkline)\(/, "the draft-only charts must not come back");
  assert.doesNotMatch(screen, /No drafts yet\.|No draft rows yet\./, "no empty Drafts state may be shown");
  assert.doesNotMatch(screen, /Continue editing/, "a draft cannot be reopened in the form, so no button may offer it");
}

function testTheDraftsListShowsOnlyWhenOneExists() {
  const screen = readFileSync(SCREEN, "utf8");
  const heading = screen.indexOf("Not Submitted");
  assert.notEqual(heading, -1, "the Tracking tab still lists imported drafts");
  const guard = screen.lastIndexOf("{!isLoading && workspace.drafts.length > 0 ? (", heading);
  assert.ok(
    guard !== -1 && heading - guard < 600,
    "the Drafts list must render only when a draft exists, never as an empty card",
  );
  const createTab = screen.indexOf("<span>Create</span>");
  assert.notEqual(createTab, -1, "the Create tab still exists");
  const nextTab = screen.indexOf("</button>", createTab);
  assert.doesNotMatch(
    screen.slice(createTab, nextTab),
    /workspace\.drafts\.length/,
    "the Create tab must not carry a drafts count badge",
  );
}

export function runMarketingRequestNoEmptyDraftsTests() {
  testTheAlwaysEmptyDraftPartsAreGone();
  testTheDraftsListShowsOnlyWhenOneExists();
}
