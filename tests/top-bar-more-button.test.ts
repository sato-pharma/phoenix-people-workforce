import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { morePagesLabel, pendingTotal, tabsThatFit, type PendingSlot } from "../src/lib/navigation/nav-row-fit.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The "…" at the end of a top row says what is waiting behind it (owner, 26 Dec 2026, "Fix the top bar").
 *
 * A tab that does not fit goes behind the "…", and its number went with it: three leave requests, two of
 * them late, were waiting under a button that showed three dots. So the button carries the total, each
 * page in its list carries its own number, and the row leaves room for the button as it is really drawn.
 */

const slot = (count: number, overdue = false, unavailable = false): PendingSlot => ({ count, overdue, unavailable });

export function runTopBarMoreButtonTests() {
  // ── What waits behind the button ─────────────────────────────────────────────────────────────
  assert.deepEqual(pendingTotal([slot(3, true), slot(4), undefined]), slot(7, true), "the button carries the sum of every hidden page's number");
  assert.deepEqual(pendingTotal([slot(3), slot(4)]), slot(7), "nothing late behind it, nothing late on it");
  assert.equal(pendingTotal([slot(0, true), slot(2)]).overdue, false, "an empty queue cannot make the button late");
  assert.deepEqual(pendingTotal([undefined, slot(0)]), slot(0), "a number still on its way counts as none yet");
  assert.deepEqual(pendingTotal([slot(0, false, true), slot(0)]), slot(0, false, true), "a number that could not be read is remembered, never taken for an empty queue");

  // ── The same thing in words, for the pointer and for a screen reader ─────────────────────────
  assert.equal(morePagesLabel(5, slot(3, true)), "5 more pages on this row, 3 waiting, some late");
  assert.equal(morePagesLabel(1, slot(2)), "1 more page on this row, 2 waiting");
  assert.equal(morePagesLabel(4, slot(0)), "4 more pages on this row");
  assert.equal(morePagesLabel(4, slot(0, false, true)), "4 more pages on this row, a number could not be read");

  // ── How many tabs fit ────────────────────────────────────────────────────────────────────────
  const row = (room: number, moreWidth = 26, widths: Array<number | undefined> = [100, 100, 100]) =>
    tabsThatFit({ gap: 4, moreWidth, room, widths });
  assert.equal(row(308), 3, "a row that fits exactly shows every tab and keeps no room for a button it will not draw");
  assert.equal(row(307), 2, "one pixel short, the last tab goes behind the button");
  assert.equal(row(234), 2, "two tabs, two gaps and the bare button are 234px");
  assert.equal(row(234, 48), 1, "the same row with a number on the button is too narrow for the second tab, so it moves, never squeezed");
  assert.equal(row(150, 26, [100, undefined, 100]), 3, "a tab never drawn yet is shown, or it could never be measured");
  // The width of the button depends on what is hidden, and what is hidden depends on that width. It
  // settles only because a wider button never makes room for more tabs.
  for (let room = 0; room <= 320; room += 7) {
    let last = Number.POSITIVE_INFINITY;
    for (const moreWidth of [26, 40, 48, 56, 70]) {
      const cut = row(room, moreWidth);
      assert.ok(cut <= last, `at ${room}px a ${moreWidth}px button shows ${cut} tabs, more than a narrower one's ${last}`);
      last = cut;
    }
  }

  // ── The bar really uses them ─────────────────────────────────────────────────────────────────
  const rows = stripComments(readFileSync("src/components/layout/horizontal-nav-rows.tsx", "utf8")).replace(/\s+/g, " ");
  const panel = stripComments(readFileSync("src/components/layout/nav-tab-menu.tsx", "utf8")).replace(/\s+/g, " ");
  const badge = stripComments(readFileSync("src/components/layout/nav-badge.tsx", "utf8")).replace(/\s+/g, " ");
  assert.ok(rows.includes("function RichNavRow(") && panel.includes("function NavMenuPanel("), "the comments were taken out, not the code");

  const more = rows.slice(rows.indexOf("function MorePagesButton("), rows.indexOf("function RichNavRow("));
  assert.ok(more.length > 200, "the button's own component must be found, or everything below passes on nothing");
  assert.ok(more.includes("hidden.map((entry) => entry.navBadge)"), "the button counts the pages it hides");
  assert.ok(more.includes("<GroupNavBadge dark={dark} navBadges={navBadges} />"), "and draws their total with the side menu's own number");
  assert.ok(more.includes("aria-label={label}") && more.includes("title={label}"), "and says it in words");
  assert.ok(/waiting\.count === 0 && waiting\.unavailable \? \( <UnavailableNavBadge/.test(more), "a number that could not be read is drawn as a dash, not as nothing");
  assert.ok(more.includes('data-navrow-more=""') && more.includes("ref={watchWidth}"), "the button is measured as it is drawn, again whenever its number changes its width");

  const bar = rows.slice(rows.indexOf("function RichNavRow("));
  assert.ok(/<MorePagesButton [^>]*hidden=\{overflowed\}/.test(bar), "what the button hides is exactly what the row cut off");
  assert.ok(/moreWidth: row\.querySelector<HTMLElement>\("\[data-navrow-more\]"\)\?\.offsetWidth \?\? OVERFLOW_BUTTON_WIDTH/.test(bar), "the row keeps the button's real width free, number included");
  assert.ok(/badge: <ApprovalNavBadge compact=\{false\} dark=\{dark\} navBadge=\{item\.navBadge\} \/>/.test(bar), "each page in the list carries its own number, so the late one can be found");
  assert.ok(panel.includes("{entry.badge}"), "and the list draws it");
  assert.ok(/<SortableNavRowTab [\s\S]*?watchWidth=\{watchWidth\}/.test(bar) && rows.includes("const stop = watchWidth(node)") && rows.includes("ref={bindSlot}"), "a tab that grows because its number arrived makes the row measure itself again");
  assert.ok(rows.includes("new ResizeObserver(() => latest.current())"), "and it asks the row's latest measure, not the one from its first drawing");
  assert.ok(badge.includes("const { count: total, overdue } = usePendingTotal(navBadges)"), "a folded heading and the button add up in one place");
}
