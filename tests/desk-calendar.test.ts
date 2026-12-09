import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  buildDeskCalendarDays,
  DESK_CALENDAR_CELLS,
  DESK_CALENDAR_WEEKDAYS,
  deskCalendarLongDate,
  deskCalendarMonthOf,
  deskCalendarMonthTitle,
  deskCalendarTodayIso,
  shiftDeskCalendarMonth,
} from "../src/lib/desk-calendar/month-grid.ts";
import { stripComments } from "./support/comment-strip.ts";

// The topbar desk calendar (owner, 9 Dec 2026: "in admin account beside the calculator add a
// calendar that can be pinned opened"). Two promises, and this file pins both.
//
//   1. IT SHOWS THE RIGHT DAY. A calendar that puts the 1st under the wrong weekday, or calls
//      yesterday "today" for the two or three hours Cairo is ahead of UTC, is worse than none.
//   2. THE PIN MEANS IT STAYS. Pinned, nothing but its own close button or the topbar button may
//      close it, and it comes back after a reload. Unpinned it is an ordinary popover. Both are
//      properties of how the component is written, so the last sections read the source.

const SOURCE_ROOT = new URL("../src/", import.meta.url);

function source(path: string): string {
  return stripComments(readFileSync(fileURLToPath(new URL(path, SOURCE_ROOT)), "utf8"));
}

export function runDeskCalendarTests() {
  // ── 1. A month's page ───────────────────────────────────────────────────────────────────────
  assert.deepEqual([...DESK_CALENDAR_WEEKDAYS], ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], "Sunday first, like the app's other month grids");

  // December 2026 opens on a Tuesday: two November days lead it in.
  const december = buildDeskCalendarDays({ month: 12, year: 2026 });
  assert.equal(december.length, DESK_CALENDAR_CELLS);
  assert.equal(DESK_CALENDAR_CELLS, 42, "six full weeks, so the panel never changes height under the cursor");
  assert.deepEqual(december[0], { day: 29, inMonth: false, iso: "2026-11-29" });
  assert.deepEqual(december[2], { day: 1, inMonth: true, iso: "2026-12-01" }, "1 December 2026 sits in the Tuesday column");
  assert.deepEqual(december[32], { day: 31, inMonth: true, iso: "2026-12-31" });
  assert.deepEqual(december[33], { day: 1, inMonth: false, iso: "2027-01-01" }, "the page runs on into the next YEAR");
  assert.deepEqual(december[41], { day: 9, inMonth: false, iso: "2027-01-09" });
  assert.equal(december.filter((cell) => cell.inMonth).length, 31);

  // A month that opens on a Sunday has no leading days at all.
  const november = buildDeskCalendarDays({ month: 11, year: 2026 });
  assert.deepEqual(november[0], { day: 1, inMonth: true, iso: "2026-11-01" });
  assert.equal(november.filter((cell) => cell.inMonth).length, 30);

  // Leap years, including the century rule.
  assert.equal(buildDeskCalendarDays({ month: 2, year: 2028 }).filter((cell) => cell.inMonth).length, 29);
  assert.equal(buildDeskCalendarDays({ month: 2, year: 2027 }).filter((cell) => cell.inMonth).length, 28);
  assert.equal(buildDeskCalendarDays({ month: 2, year: 2100 }).filter((cell) => cell.inMonth).length, 28, "2100 is not a leap year");

  // Every page is 42 consecutive days with no repeat and no gap, whatever the month.
  for (let step = -30; step <= 30; step += 1) {
    const page = shiftDeskCalendarMonth({ month: 12, year: 2026 }, step);
    const days = buildDeskCalendarDays(page);
    assert.equal(new Set(days.map((cell) => cell.iso)).size, 42, `${deskCalendarMonthTitle(page)}: no day twice`);
    for (let index = 1; index < days.length; index += 1) {
      const gap = Date.parse(`${days[index].iso}T00:00:00Z`) - Date.parse(`${days[index - 1].iso}T00:00:00Z`);
      assert.equal(gap, 86_400_000, `${deskCalendarMonthTitle(page)}: ${days[index - 1].iso} is followed by the next day`);
    }
    assert.equal(new Date(`${days[0].iso}T00:00:00Z`).getUTCDay(), 0, `${deskCalendarMonthTitle(page)}: the page starts on a Sunday`);
    assert.ok(days.slice(0, 7).some((cell) => cell.inMonth), `${deskCalendarMonthTitle(page)}: the 1st is in the first week`);
  }

  // ── 2. Turning the page ─────────────────────────────────────────────────────────────────────
  assert.deepEqual(shiftDeskCalendarMonth({ month: 12, year: 2026 }, 1), { month: 1, year: 2027 });
  assert.deepEqual(shiftDeskCalendarMonth({ month: 1, year: 2027 }, -1), { month: 12, year: 2026 });
  assert.deepEqual(shiftDeskCalendarMonth({ month: 12, year: 2026 }, 12), { month: 12, year: 2027 }, "twelve months is the year button");
  assert.deepEqual(shiftDeskCalendarMonth({ month: 3, year: 2026 }, -12), { month: 3, year: 2025 });
  assert.deepEqual(shiftDeskCalendarMonth({ month: 6, year: 2026 }, -30), { month: 12, year: 2023 });

  // ── 3. Today is CAIRO's date ────────────────────────────────────────────────────────────────
  // Winter, Cairo is UTC+2: 22:30 UTC on the 8th is already 00:30 on the 9th there.
  assert.equal(deskCalendarTodayIso(new Date("2026-12-08T21:59:00Z")), "2026-12-08");
  assert.equal(deskCalendarTodayIso(new Date("2026-12-08T22:30:00Z")), "2026-12-09", "after midnight in Cairo it is the next day, whatever UTC says");
  // Summer, Cairo is UTC+3 since daylight saving came back in 2023: the day turns at 21:00 UTC.
  assert.equal(deskCalendarTodayIso(new Date("2026-07-14T20:59:00Z")), "2026-07-14");
  assert.equal(deskCalendarTodayIso(new Date("2026-07-14T21:00:00Z")), "2026-07-15", "summer time moves Cairo's midnight an hour earlier");
  // And the year turns with it.
  assert.equal(deskCalendarTodayIso(new Date("2026-12-31T22:00:00Z")), "2027-01-01");

  // ── 4. How a date is written ────────────────────────────────────────────────────────────────
  assert.equal(deskCalendarMonthTitle({ month: 12, year: 2026 }), "December 2026");
  assert.equal(deskCalendarLongDate("2026-12-09"), "Wednesday 9 December 2026");
  assert.equal(deskCalendarLongDate("2026-12-14"), "Monday 14 December 2026");
  assert.equal(deskCalendarLongDate("2028-02-29"), "Tuesday 29 February 2028");
  assert.deepEqual(deskCalendarMonthOf("2026-12-09"), { month: 12, year: 2026 });
  assert.equal(deskCalendarMonthOf("2027-02-29"), null, "a date that does not exist is not rolled into March");
  assert.equal(deskCalendarMonthOf("9 December"), null);
  assert.equal(deskCalendarLongDate("not a date"), "not a date", "an unreadable date is shown as it came, never as a guess");

  const grid = source("lib/desk-calendar/month-grid.ts");
  assert.doesNotMatch(grid, /Intl\.|toLocale|Africa\/Cairo|getFullYear\(|getMonth\(|getDate\(|getDay\(/,
    "the calendar's arithmetic never asks the browser for a zone, a locale or a local date — only UTC fields of the shipped Cairo wall clock");
  assert.match(grid, /cairoWallClock\(now\)/, "today comes from the offset table that ships with the code");

  // ── 5. THE PIN ──────────────────────────────────────────────────────────────────────────────
  const widget = source("components/layout/calendar-widget.tsx");
  const panel = source("components/layout/calendar-panel.tsx");

  // It is the BUTTON that knows the pin, because a pinned calendar has to open with the page —
  // before the panel's own code has been fetched.
  assert.match(widget, /const PIN_STORAGE_KEY = "phoenix\.calendar\.pinned";/);
  assert.match(widget, /window\.localStorage\.getItem\(PIN_STORAGE_KEY\) === "1"/, "the pin is read back from this browser's storage, so it survives a reload");
  assert.match(widget, /window\.localStorage\.setItem\(PIN_STORAGE_KEY, "1"\)/);
  assert.match(widget, /const pinned = useSyncExternalStore\(subscribePinned, readPinned, pinnedOnServer\);/,
    "the pin is read through useSyncExternalStore: the server renders it closed and the browser opens it on hydrate, with no mismatch");
  assert.match(widget, /const open = pinned \|\| openedByHand;/, "pinned is open — on every page, with nothing clicked");
  assert.match(widget, /function pinnedOnServer\(\): boolean \{\s*return false;\s*\}/);
  assert.doesNotMatch(panel, /PIN_STORAGE_KEY|phoenix\.calendar\.pinned/, "the panel is told the pin; it never keeps a second copy of it");

  // Closing a pinned calendar takes the pin out — or the next page would open it again.
  assert.match(widget, /const close = useCallback\(\(\) => \{\s*setOpenedByHand\(false\);\s*if \(readPinned\(\)\) writePinned\(false\);\s*\}, \[\]\);/);
  // Taking the pin out leaves it open, as a popover.
  assert.match(widget, /if \(!next\) setOpenedByHand\(true\);/, "unpinning must not shut a calendar that only the pin was holding open");

  // Pinned: nothing listens on the document. The effect's FIRST line is the way out.
  assert.match(panel, /useEffect\(\(\) => \{\s*if \(pinned\) return;\s*function handlePress\(/,
    "while pinned the calendar puts no listener on the document, so nothing typed or clicked behind it can close it");
  assert.equal([...panel.matchAll(/document\.addEventListener\(/g)].length, 2, "exactly the outside press and Escape, both inside the unpinned effect");
  // Unpinned: a popover. The press is watched, never stopped, and the topbar button is left alone.
  assert.match(panel, /document\.addEventListener\("pointerdown", handlePress, true\);/);
  assert.match(panel, /if \(event\.key === "Escape"\) onClose\(\);/);
  assert.match(panel, /if \(panelRef\.current\?\.contains\(target\)\) return;/, "a press inside the calendar never closes it");
  assert.match(panel, /target\.closest\("\[data-desk-calendar-trigger\]"\)\) return;/,
    "a press on the topbar button is left to that button — closing first would have its click reopen the calendar");
  assert.match(widget, /data-desk-calendar-trigger=""/);
  assert.doesNotMatch(panel, /preventDefault\(\);\s*onClose|stopPropagation/, "the outside press still lands on whatever was under it");

  // ── 6. It floats like the calculator ────────────────────────────────────────────────────────
  assert.ok(panel.includes("createPortal(") && panel.includes("document.body"),
    "the panel mounts through a portal to document.body: the topbar's backdrop-blur would trap a fixed panel inside the chrome");
  assert.doesNotMatch(`${widget}\n${panel}`, /className=\{?["'`][^"'`]*inset-0/, "no full-screen backdrop — every pixel outside the calendar belongs to the page");
  assert.match(panel, /handleDragStart[\s\S]{0,700}?closest\("button"\)\) return;/,
    "a press that began on the pin or the close button must not start a drag, or pointer capture eats that button's click");
  assert.match(panel, /const POSITION_STORAGE_KEY = "phoenix\.calendar\.position";/, "where he left it is remembered, apart from the calculator's own place");
  assert.doesNotMatch(`${widget}\n${panel}`, /\brounded(-[a-z0-9[\]]+)?\b/, "square edges: the panel is portalled outside the admin shell, where rounded-full would stay round");
  assert.match(panel, /aria-pressed=\{pinned\}/, "the pin button says which state it is in");

  // ── 7. It is actually mounted, beside the calculator, in the admin chrome only ──────────────
  const topbar = source("components/layout/topbar.tsx");
  assert.ok(topbar.includes('from "@/components/layout/calendar-widget"'), "the topbar must import the calendar");
  assert.match(topbar, /isAdminMode \? <CalendarWidget isAdminMode=\{isAdminMode\} \/> : null/, "the calendar renders in the admin chrome only");
  const calculatorAt = topbar.indexOf("<CalculatorWidget");
  const calendarAt = topbar.indexOf("<CalendarWidget");
  const scaleAt = topbar.indexOf("<DisplayScaleControl");
  assert.ok(calculatorAt > 0 && calculatorAt < calendarAt && calendarAt < scaleAt, "the calendar is the very next control after the calculator");
  assert.doesNotMatch(topbar.slice(calculatorAt, calendarAt), /<(?!CalculatorWidget)[A-Z]\w+/, "nothing sits between the calculator and the calendar");
}
