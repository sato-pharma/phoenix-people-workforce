import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { stripComments } from "./support/comment-strip.ts";

// ─────────────────────────────────────────────────────────────────────────────
// Every portal `<table>` a phone can reach must be desktop-only, with cards beside it.
//
// The owner's standing rule: "desktop shows full tables/dashboards, mobile never does —
// mobile gets cards." The portal already honours it almost everywhere through
// `PortalDesktopTable`, which is hidden under 768px by the `[data-portal-desktop-table]`
// rule in enterprise-shell.tsx. An audit of all 110 portal pages on 2026-08-16 — run
// straight after the 16px input floor fixed the systemic zoom defect
// (employee-portal-mobile-input-zoom.test.ts) — found three raw tables that had escaped it.
//
// What a raw table costs on a phone is not "it looks cramped". Each of these lost a
// specific column off the right edge, and in every case it was the column that carried
// the identity of the row:
//
//   • targets-workspace       the customer NAME in the drill-down, inside a nested <table>
//                             a phone has nothing to scroll sideways
//   • bulk-cv-extraction      the CV file name AND the Review button, CLIPPED not scrolled
//                             (the wrapper was overflow-hidden), so a queued CV read as
//                             "this one cannot be reviewed"
//   • intake-health-view      four columns of counts whose headers scroll off the top,
//                             leaving unlabelled numbers
//
// This test pins the fix by SHAPE, not by class-string: for each file, every <table> must
// be desktop-gated, and a md:hidden sibling must exist. A future edit that deletes the
// cards, or adds a fourth ungated table, fails here.
// ─────────────────────────────────────────────────────────────────────────────

/** Tailwind's `md:` breakpoint. Below it the portal shows cards; at and above it, tables. */
const MOBILE_MAX_WIDTH_PX = 767;

/**
 * A `<table>` is safe on a phone when it is hidden below `md`. Three spellings are in use
 * and all three are correct:
 *   - `data-portal-desktop-table` — the shared attribute enterprise-shell.tsx display:none's
 *   - `hidden … md:block` on the wrapper div
 *   - `hidden … md:table` on the table itself
 */
const DESKTOP_GATES = [/data-portal-desktop-table/, /\bmd:block\b/, /\bmd:table\b/];

const CONVERTED = [
  "../src/components/sales/targets-workspace.tsx",
  "../src/components/recruitment/bulk-cv-extraction-panel.tsx",
  "../src/components/recruitment/intake-health-view.tsx",
  // Born converted (2026-09-16): the Medical Rep Targets tab ships its desktop table and phone cards together.
  "../src/components/sales/rep-targets-view.tsx",
];

function read(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), "utf8");
}

function tableOffsets(source: string): number[] {
  const offsets: number[] = [];
  const pattern = /<table[\s>]/g;
  let match = pattern.exec(source);
  while (match !== null) {
    offsets.push(match.index);
    match = pattern.exec(source);
  }
  return offsets;
}

export function runEmployeePortalMobileTableCardTests() {
  for (const path of CONVERTED) {
    const source = stripComments(read(path));
    const offsets = tableOffsets(source);

    assert.ok(
      offsets.length > 0,
      `${path} was converted to keep its desktop table and add cards beside it. No <table> at ` +
        "all means the desktop view was dropped, which is the opposite of the owner's rule.",
    );

    // ── HEADLINE: not one ungated table survives ─────────────────────────────
    // The gate is looked for in the 240 characters before the tag — far enough to cover a
    // wrapper div on its own line, short enough that it cannot borrow a gate from an
    // unrelated block further up the file.
    for (const offset of offsets) {
      const window = source.slice(Math.max(0, offset - 240), offset + 200);
      const gated = DESKTOP_GATES.some((gate) => gate.test(window));
      const line = source.slice(0, offset).split("\n").length;
      assert.ok(
        gated,
        `${path}:${line} renders a <table> that is still visible at ${MOBILE_MAX_WIDTH_PX}px. ` +
          "A portal table must be desktop-only — carry `data-portal-desktop-table`, or sit " +
          "inside a `hidden … md:block` wrapper, or be `hidden … md:table` itself. On a phone " +
          "an ungated table pushes its widest column (a customer name, a CV file name) off the " +
          "right edge, and the owner's rule is cards there, not a sideways scroll.",
      );
    }

    // ── The cards actually exist ─────────────────────────────────────────────
    // A table hidden below md with nothing in its place is a blank screen, which is worse
    // than the cramped table it replaced.
    assert.match(
      source,
      /\bmd:hidden\b/,
      `${path} hides its table below md but renders no md:hidden card block, so a phone gets ` +
        "an empty panel where the data used to be.",
    );
  }

  // ── targets-workspace: one drill-down implementation, two surfaces ─────────
  // The desktop row's <td colSpan> and the phone card render the SAME component. Two copies
  // of the brick → distributor → customer maths could disagree about a target, which is the
  // one thing a targets screen may never do.
  const targets = stripComments(read(CONVERTED[0]));
  assert.match(
    targets,
    /function SourceBreakdown\(/,
    "targets-workspace must keep the drill-down in a single <SourceBreakdown /> component.",
  );
  assert.equal(
    (targets.match(/<SourceBreakdown\b/g) ?? []).length,
    2,
    "targets-workspace must render <SourceBreakdown /> exactly twice — once in the desktop " +
      "row's expanded <td>, once in the phone card. Inlining either one back would let the two " +
      "surfaces report different sales for the same area and product.",
  );

  // The per-row numbers are derived once for both surfaces, for the same reason.
  assert.match(
    targets,
    /const viewRow = \(row: TargetGridRow\)/,
    "targets-workspace must derive each row's target, achievement and drill state in one " +
      "`viewRow` helper read by both the desktop grid and the phone cards.",
  );

  // ── intake-health-view: every heading of "By channel" reads whole ──────────
  // The panel is half a row from `lg` up and app/globals.css lets a portal table break a word
  // anywhere, so a column narrower than its heading printed "CANDIDA / TES" and "ERROR / S"
  // (owner, 23 Dec 2026). `NEEDS_PX` is the room each heading takes with its padding and border,
  // measured in the browser at the 12.48px the shells draw a heading in; the first column's is its
  // longest channel name, "Careers website", which is wider than its heading. The narrowest panel that
  // still shows the table is the container switch itself; below it the labelled list takes over.
  {
    const NEEDS_PX = { Channel: 133, Total: 64, Candidates: 105, Errors: 75 };
    const intake = stripComments(read("../src/components/recruitment/intake-health-view.tsx"));
    const start = intake.indexOf('title="By channel"');
    const panel = intake.slice(start, intake.indexOf('title="By outcome"'));
    assert.ok(start > 0 && panel.length > 0, "intake-health-view must keep its By channel panel.");
    assert.match(panel, /"@container"/, "the By channel table must measure its own panel, not the screen.");

    const shown = /hidden w-full table-fixed[^"]*@min-\[(\d+)rem\]:md:table/.exec(panel);
    const listGone = /@min-\[(\d+)rem\]:md:hidden/.exec(panel);
    assert.ok(shown && listGone, "the By channel table and its list must switch on the panel's own width.");
    assert.equal(shown[1], listGone[1], "the table must appear at the exact width the list goes away.");

    const widths = [...panel.matchAll(/<col className="w-\[(\d+)%\]"/g)].map((match) => Number(match[1]));
    const headings = [...panel.matchAll(/<th className="[^"]*">([^<]+)<\/th>/g)].map((match) => match[1]);
    assert.deepEqual(headings, Object.keys(NEEDS_PX), "a changed heading needs its own measured width here.");
    assert.equal(widths.reduce((sum, width) => sum + width, 0), 100, "the By channel columns must fill the table.");
    const narrowest = Number(shown[1]) * 16;
    headings.forEach((heading, index) => {
      const room = (widths[index] / 100) * narrowest;
      const needs = NEEDS_PX[heading as keyof typeof NEEDS_PX];
      assert.ok(
        room >= needs,
        `"${heading}" gets ${room.toFixed(0)}px in a ${narrowest}px panel and needs ${needs}px, so the word ` +
          "is cut in the middle. Widen its column or raise the width at which the table appears.",
      );
    });
  }

  // ── PortalDesktopTable is the <table>; nesting one inside it is a hydration bug ──
  // early-birds-rep-table nested a second <table> inside it until 2026-08-16. The HTML
  // parser foster-parents a nested table out of its parent while React's client render
  // keeps it nested, so server and client markup disagree.
  for (const path of [
    "../src/components/early-birds/early-birds-rep-table.tsx",
    ...CONVERTED,
  ]) {
    const source = stripComments(read(path));
    assert.doesNotMatch(
      source,
      /<PortalDesktopTable[^>]*>\s*<table/,
      `${path} nests a <table> inside <PortalDesktopTable>, which already IS the table. That ` +
        "emits <table><table> on the server, the parser lifts the inner one out, and the page " +
        "hydrates with a mismatch. Pass <thead>/<tbody> as its children instead.",
    );
  }

  // ── A card title must WRAP on a phone, never push the page sideways ─────
  // PortalRecordCard is the mobile half of every converted table — 30 files as of
  // 2026-08-21 — and its <h3> carried a bare `whitespace-nowrap`. With no clipping and no
  // ellipsis (both correct: the owner forbids truncating text) a long title simply
  // overflowed the card. Measured in a real 375px viewport with the longest real rep name,
  // 52 chars: the title needed 436px inside a 267px slot, and the PAGE's scrollWidth went
  // to 455px — the phone scrolled sideways. That is precisely the defect the card layout
  // exists to remove, so it must not come back. 37 of 108 CRM reps are long enough to hit it.
  //
  // The rule survives where it can: `md:whitespace-nowrap` keeps the title on one line from
  // 768px up, and no desktop table is touched.
  // ── THE WHOLE PORTAL, not four named files ───────────────────────────────
  // Everything above pins the four files that were CONVERTED. That list is a record of what was
  // fixed, and it can only ever guard what someone remembered to add to it — a raw <table> in any
  // other portal file was never checked at all. Swept 2026-09-29 across all 237 portal .tsx files
  // with the same detector the loop above uses: **zero ungated tables**. So the rule is stated as
  // an absolute, not a ratchet — there is no backlog to work off, only a clean state to hold.
  //
  // A NOTE ON THE DETECTOR, because a cruder one gives a frightening and wrong answer. Counting
  // `<table` against `data-portal-desktop-table` per file reports 20 breaches in 12 files; every
  // one of those is a real table sitting correctly inside a `hidden … md:block` wrapper, which is
  // one of the three accepted spellings. Read the 240-character window, as below, or the count is
  // fiction.
  {
    // Relative to the repo root, like the other ratchets (fits-the-screen-ratchet.test.ts) —
    // the harness runs from there. An import.meta.url URL cannot be used: this repo's path
    // contains a space, and `new URL(...).pathname` hands back `Phoenix%20Workforce`.
    const portalRoots = ["app/employee-portals", "src/components/employee-portal"];
    const offenders: string[] = [];

    for (const rootPath of portalRoots) {
      const stack = [rootPath];
      while (stack.length > 0) {
        const current = stack.pop() as string;
        for (const entry of readdirSync(current)) {
          const full = path.join(current, entry);
          if (statSync(full).isDirectory()) {
            stack.push(full);
            continue;
          }
          if (!entry.endsWith(".tsx")) continue;
          const source = stripComments(readFileSync(full, "utf8"));
          for (const offset of tableOffsets(source)) {
            const window = source.slice(Math.max(0, offset - 240), offset + 200);
            if (DESKTOP_GATES.some((gate) => gate.test(window))) continue;
            const line = source.slice(0, offset).split("\n").length;
            offenders.push(`${path.relative(rootPath, full).split(path.sep).join("/")}:${line}`);
          }
        }
      }
    }

    assert.deepEqual(
      offenders,
      [],
      `these portal <table>s are still visible at ${MOBILE_MAX_WIDTH_PX}px: ${offenders.join(", ")}. ` +
        "A portal table must be desktop-only — carry `data-portal-desktop-table`, or sit inside a " +
        "`hidden … md:block` wrapper, or be `hidden … md:table` itself — with a `md:hidden` card " +
        "block beside it. The owner's rule is cards on a phone, never a sideways scroll.",
    );
  }

  {
    const primitives = stripComments(read("../src/components/employee-portal/portal-primitives.tsx"));
    const title = /<h3 className="([^"]*)">\{title\}<\/h3>/.exec(primitives);
    assert.ok(title, "PortalRecordCard's <h3>{title}</h3> was not found in portal-primitives.tsx.");
    const classes = title[1].split(/\s+/);
    assert.ok(
      !classes.includes("whitespace-nowrap"),
      "PortalRecordCard's title carries an unconditional `whitespace-nowrap`. On a 375px phone a " +
        "long name then overflows the card and the whole page scrolls sideways, which is the " +
        "defect the cards replace. Use `md:whitespace-nowrap` so it wraps below md and stays on " +
        "one line above it.",
    );
    assert.ok(
      classes.includes("md:whitespace-nowrap"),
      "PortalRecordCard's title must keep `md:whitespace-nowrap`, so a card rendered at desktop " +
        "width still puts its title on a single line.",
    );
  }
}
