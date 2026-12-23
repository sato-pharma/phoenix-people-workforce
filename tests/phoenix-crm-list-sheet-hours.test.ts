import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  foldHoursCell,
  parseHourToken,
  parseListSheetHours,
  weekdayOfToken,
} from "../src/lib/phoenix-crm/list-sheet-hours.ts";
import { parseTimings, weekTimingsText } from "../src/lib/phoenix-crm/timings.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * Phoenix CRM — the clinic's days and hours, read out of ONE spreadsheet cell.
 *
 * Owner's instruction, 2026-10-05: *"put the clinic days and hours in the SFE's list-template sheet."*
 * The field audit counted 1,238 presses of the timings editor's weekday buttons against 554 presses that
 * recorded a call: the rep was typing about three day-and-hour rows per customer, at the door, across a
 * list of about 670 names. The sheet carries them once instead.
 *
 * What this pins, and why each one would otherwise go wrong quietly:
 *
 *   (a) The cell is FREE TEXT and the rules are forgiving, but an unreadable cell returns null and never
 *       refuses the row — exactly the owner's ruling about the grade and the potential on this same
 *       sheet. A sheet that refuses 170 rows over a time column costs more than the column saves.
 *   (b) A MARKER-LESS RANGE keeps both ends in the same half of the day. Read end-by-end, "5-8" came out
 *       17:00 → 08:00 and `parseTimings` then refused the whole cell, so the commonest way to write a
 *       clinic's evening silently became no hours at all.
 *   (c) THE ARABIC "AND" IS GLUED TO THE DAY. "السبت والاثنين" is two days written as two words, the
 *       second being `والاثنين`; no word-boundary split separates them, so splitting on `\bو` found
 *       Saturday and dropped Monday without a word.
 *   (d) `parseTimings` IS THE ONLY AUTHORITY on what a valid set is. No second opinion lives here, or
 *       the sheet and the door come to disagree about the same clinic.
 *   (e) IT CANNOT WRITE A PLACE. The frozen-place rule is about a POSITION; this file must never grow a
 *       latitude, a brick or an address, and it must never be "fixed" back by deleting the column.
 */

const DAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as const;

/**
 * Every window a cell names, as `weekday:start-end`, SORTED.
 *
 * Ordered by weekday then start, on purpose: the module's own `sortTimings` puts SATURDAY first, and
 * which day leads is pinned where that order matters. This file is about what the cell SAYS, so it
 * compares the set in a fixed order of its own.
 */
function windows(cell: string): string[] {
  const timings = parseListSheetHours(cell);
  if (!timings) return [];
  return [...timings]
    .sort((left, right) => left.weekday - right.weekday || left.startMinute - right.startMinute)
    .map((timing) => `${timing.weekday}:${timing.startMinute}-${timing.endMinute ?? "open"}`);
}

// ── The folding, which every match runs through ──────────────────────────────────────────────────
function checkFolding(): void {
  // A phone keyboard produces Arabic-Indic digits and ExcelJS hands them straight through; unfolded,
  // "٥:٠٠" reads as no time at all.
  assert.equal(foldHoursCell("٥:٣٠ م"), "5:30 م", "Arabic-Indic digits become ASCII");
  assert.equal(foldHoursCell("۵:۳۰"), "5:30", "and so do the Persian forms a keyboard can emit");
  assert.equal(foldHoursCell("الإثنين"), "الاثنين", "alif variants are one letter");
  assert.equal(foldHoursCell("5 – 8"), "5 - 8", "an en dash is a hyphen");
  assert.equal(foldHoursCell("5 — 8"), "5 - 8", "and so is an em dash — Excel's autocorrect makes both");
  assert.equal(foldHoursCell("Sat، Mon"), "sat, mon", "the Arabic comma separates segments like a plain one");
  assert.equal(foldHoursCell("  Sat   5:00   PM "), "sat 5:00 pm", "runs of space collapse");
  assert.equal(foldHoursCell(null), "", "and a cell nobody filled folds to nothing");
}

// ── One clock reading ────────────────────────────────────────────────────────────────────────────
function checkHourToken(): void {
  assert.equal(parseHourToken("17:00", null), 17 * 60, "a 24-hour time is taken as written");
  assert.equal(parseHourToken("5:30 pm", null), 17 * 60 + 30, "an explicit PM is honoured");
  assert.equal(parseHourToken("12 am", null), 0, "midnight is 00:00, not 12:00");
  assert.equal(parseHourToken("12 pm", null), 12 * 60, "and noon is 12:00, not 24:00");
  assert.equal(parseHourToken("5:00 م", null), 17 * 60, "the Arabic م is PM");
  assert.equal(parseHourToken("9 ص", null), 9 * 60, "and the Arabic ص is AM");
  assert.equal(parseHourToken("5", "pm"), 17 * 60, "a marker found elsewhere in the window reaches both ends");

  // 🔴 The owner's own example is "Saturday 2 to 4", which is the afternoon and not the middle of the
  // night. 8 to 12 are left alone because a hospital round at 8:00 AM is real.
  assert.equal(parseHourToken("2", null), 14 * 60, "a bare 2 is the afternoon");
  assert.equal(parseHourToken("7", null), 19 * 60, "and so is a bare 7");
  assert.equal(parseHourToken("8", null), 8 * 60, "a bare 8 is the morning round, untouched");
  assert.equal(parseHourToken("11", null), 11 * 60, "and a bare 11 stays in the morning");
  assert.equal(parseHourToken("2", "keep-as-written"), 2 * 60, "and the rule can be switched off, which only the range end needs");

  assert.equal(parseHourToken("24:00", null), 0, "24:00 is midnight at the end of the day");
  assert.equal(parseHourToken("13 pm", null), null, "13 PM is not a time");
  assert.equal(parseHourToken("25:00", null), null, "nor is a 25th hour");
  assert.equal(parseHourToken("5:75", null), null, "nor a 75th minute");
  assert.equal(parseHourToken("evening", null), null, "and a word is not a clock reading");
}

// ── The weekday, in both languages ───────────────────────────────────────────────────────────────
function checkWeekday(): void {
  assert.equal(weekdayOfToken("Saturday"), DAYS.Sat, "the full English name");
  assert.equal(weekdayOfToken("sat"), DAYS.Sat, "its short form, folded");
  assert.equal(weekdayOfToken("Tue."), DAYS.Tue, "with the full stop a rep types");
  assert.equal(weekdayOfToken("السبت"), DAYS.Sat, "the Arabic name");
  assert.equal(weekdayOfToken("اتنين"), DAYS.Mon, "the spoken Arabic spelling, without the article");
  assert.equal(weekdayOfToken("الإثنين"), DAYS.Mon, "and the hamza'd one, which folds to the same token");

  // 🔴 (c) — Arabic joins the conjunction to the noun. This is the assertion that was red.
  assert.equal(weekdayOfToken("والاثنين"), DAYS.Mon, "a day with the Arabic 'and' glued to its front is still that day");
  assert.equal(weekdayOfToken("و"), null, "but a lone conjunction names no day");
  assert.equal(weekdayOfToken("whenever"), null, "and neither does a word that is not one");
}

// ── Whole cells, the way they are actually written ───────────────────────────────────────────────
function checkCells(): void {
  assert.deepEqual(windows("Sat 5:00 PM - 8:00 PM"), ["6:1020-1200"], "the format the sheet asks for");
  assert.deepEqual(windows("Saturday 17:00-20:00"), ["6:1020-1200"], "and the 24-hour one");
  assert.deepEqual(
    windows("Sat 5:00 PM - 8:00 PM, Mon 6:00 PM"),
    ["1:1080-open", "6:1020-1200"],
    "two days, one with an open-ended window — the sheet's own hint, read back",
  );

  // Days sharing one window, which is how the rep's own editor works: tick the days, write the hour once.
  assert.deepEqual(
    windows("Sat, Mon, Tue 17:00-20:00"),
    ["1:1020-1200", "2:1020-1200", "6:1020-1200"],
    "a segment naming days and no time takes the window of the next segment that has one",
  );

  // 🔴 (b) — the range keeps both ends in one half of the day.
  assert.deepEqual(windows("Sat 5-8"), ["6:1020-1200"], "a marker-less 5-8 is the evening, not 17:00 to 08:00");
  assert.deepEqual(windows("Sat 6-9"), ["6:1080-1260"], "and 6-9 likewise");
  assert.deepEqual(windows("Sat 11-2"), ["6:660-840"], "while 11-2 straddles noon as written, 11:00 to 14:00");
  assert.deepEqual(windows("Sat 2-4"), ["6:840-960"], "and the owner's own \"Saturday 2 to 4\" is the afternoon");
  assert.deepEqual(windows("Sat 10 to 12"), ["6:600-720"], "\"to\" reads as a range, not two lone times");

  // The late clinic: an end before its start rolls into the next morning, which is what the module's
  // own `resolveEndMinute` does. Forcing the range into one half of the day would have lost this.
  assert.deepEqual(windows("Sat 22:00 - 1:00"), ["6:1320-1500"], "a clinic closing at 1:00 AM survives");

  // 🔴 AN END THAT SAYS ITS OWN AM OR PM IS TAKEN AT ITS WORD, even where shifting it half a day would
  // have landed it neatly after the start. Here the placing rule would read 2:00 AM as 2:00 PM and turn
  // a long evening into one hour; the written marker wins and the window crosses midnight instead.
  assert.deepEqual(windows("Sat 1:00 PM - 2:00 AM"), ["6:780-1560"], "an explicit AM on the end is not shifted into the afternoon");
  assert.deepEqual(windows("Sat 9:00 AM - 12:00 PM"), ["6:540-720"], "and an explicit PM on the end is noon, not midnight");

  // Arabic, the way a rep writes it.
  assert.deepEqual(windows("السبت والاثنين 5-8 م"), ["1:1020-1200", "6:1020-1200"], "two Arabic days sharing one evening");
  assert.deepEqual(windows("الخميس ٩:٠٠ ص - ١٢:٠٠"), ["4:540-720"], "Arabic digits and an Arabic AM");

  // Two sittings in a day, written as the second segment with no day of its own.
  assert.deepEqual(windows("Sat 10-12, 5-8"), ["6:600-720", "6:1020-1200"], "hours with no day belong to the day last named");

  // 🔴 A RUN OF DAYS IS EVERY DAY IN IT (code review, 23 Dec 2026). "Sat - Thu 5-8" is how a six-day clinic
  // is written; read day by day it loaded Saturday and Thursday and dropped the four between them.
  const satToThu = ["0:1020-1200", "1:1020-1200", "2:1020-1200", "3:1020-1200", "4:1020-1200", "6:1020-1200"];
  assert.deepEqual(windows("Sat - Thu 5-8"), satToThu, "two days joined by a dash are the whole run between them");
  assert.deepEqual(windows("Sat-Thu 5-8"), satToThu, "with no space round the dash too");
  assert.deepEqual(windows("Sat to Thu 17:00-20:00"), satToThu, "and joined by the word");
  assert.deepEqual(windows("من السبت الى الخميس 5-8 م"), satToThu, "and in Arabic, the way a rep writes it");
  assert.deepEqual(windows("Thu to Sat 5-8"), ["4:1020-1200", "5:1020-1200", "6:1020-1200"], "a run is read forward through the week");
  for (const run of ["السبت لغاية الخميس 5-8 م", "من يوم السبت لحد يوم الخميس 5-8 م", "السبت حتى الخميس 5-8 م", "Sat till Thu 5-8", "Sat until Thu 5-8", "Sat through Thu 5-8"]) {
    assert.deepEqual(windows(run), satToThu, `every word that joins a run: ${run}`);
  }
  // 🔴 A BARE DASH BETWEEN TWO NEAR DAYS IS TWO DAYS. 909 clinics on production open on exactly two days; the runs
  // are Sat to Wed, Sat to Thu and Sun to Thu.
  assert.deepEqual(windows("Sat - Tue 5-8"), ["2:1020-1200", "6:1020-1200"], "a two-day clinic written with a dash stays two days");
  assert.deepEqual(windows("السبت - الثلاثاء 5-8 م"), ["2:1020-1200", "6:1020-1200"], "in Arabic too");
  assert.deepEqual(windows("Wed - Sun 5-8"), ["0:1020-1200", "3:1020-1200"], "a dash never runs over the end of the week");
  assert.deepEqual(windows("Sun - Thu 5-8"), satToThu.filter((window) => !window.startsWith("6:")), "while five days or more is the run");
  assert.deepEqual(windows("Sat - Mon - Wed 5-8"), ["1:1020-1200", "3:1020-1200", "6:1020-1200"], "three days joined are a list, each day as named");
  assert.deepEqual(windows("Sat 10 to 12"), ["6:600-720"], "and a joiner between two hours still joins no days");

  // 🔴 ONE AM/PM MARK NEVER TURNS ANOTHER SITTING INTO A NIGHT. The morning of "10-12 and 5-8 PM" read 22:00
  // to noon, `parseTimings` refused it and the whole cell loaded no hours at all.
  assert.deepEqual(windows("Sat 10-12 and 5-8 PM"), ["6:600-720", "6:1020-1200"], "a morning beside a marked evening stays a morning");
  assert.deepEqual(windows("Sat 9-12 and 5-8 م"), ["6:540-720", "6:1020-1200"], "with the Arabic mark too");
  assert.deepEqual(windows("Sat 8-9 and 10-11 PM"), ["6:1200-1260", "6:1320-1380"], "while a mark that reads both sittings in order still reaches both");
  assert.deepEqual(windows("Sat 9-11 and 5-8 PM"), ["6:540-660", "6:1020-1200"], "a morning that would still end before midnight stays a morning");
  assert.deepEqual(windows("Sat 9-11 AM and 5-8"), ["6:540-660", "6:1020-1200"], "and an AM never makes the evening a dawn");
  assert.deepEqual(windows("Sat 9-11 AM and 5-8 PM"), ["6:540-660", "6:1020-1200"], "each sitting reads its own mark");
  assert.deepEqual(windows("Sat 10 and 5-8 PM"), ["6:600-open", "6:1020-1200"], "a lone time borrows by the same rule");

  // 🔴 A DAY TO A LINE, OR NO COMMA, IS STILL TWO DAYS. Each day took the hours of both. The break itself is only a
  // space, because the day and its hours may stand on two lines, either way round.
  assert.equal(foldHoursCell("Sat 10-12\r\nMon 5-8"), "sat 10-12 mon 5-8", "a line break is a space");
  for (const cell of ["5-8 م\nالسبت والاثنين", "Sat, Mon\n5-8", "Sat 5-8\nMon"]) {
    assert.deepEqual(windows(cell), ["1:1020-1200", "6:1020-1200"], `days and hours on two lines: ${JSON.stringify(cell)}`);
  }
  assert.deepEqual(windows("Sat 9-11\nPM"), ["6:1260-1380"], "and a mark on the next line still marks the hours");
  for (const cell of ["Sat 10-12\nMon 5-8", "Sat 10-12 Mon 5-8", "Sat 10-12 and Mon 5-8", "10-12 Sat 5-8 Mon"]) {
    assert.deepEqual(windows(cell), ["1:1020-1200", "6:600-720"], `one hour each: ${JSON.stringify(cell)}`);
  }
  assert.deepEqual(windows("5-8 Sat, Mon 5-8"), ["1:1020-1200", "6:1020-1200"], "hours written before their day still belong to it");
  assert.deepEqual(windows("Sat 5-8 and Mon"), ["1:1020-1200", "6:1020-1200"], "and a last day with no hour of its own shares the one before it");

  // 🔴 "EXCEPT" TAKES A DAY OUT. The closed Friday was the one day loaded.
  const everyDay = ["0:1020-1200", "1:1020-1200", "2:1020-1200", "3:1020-1200", "4:1020-1200", "5:1020-1200", "6:1020-1200"];
  assert.deepEqual(windows("Daily 5-8"), everyDay, "every day");
  for (const cell of ["Daily except Fri 5-8", "Daily 5-8 except Fri", "Daily 5-8, except Fri", "يوميا ما عدا الجمعة 5-8 م", "يوميا إلا الجمعة 5-8 م"]) {
    assert.deepEqual(windows(cell), satToThu, `every day but the closed one: ${cell}`);
  }
  assert.deepEqual(windows("Sat - Thu except Mon 5-8"), satToThu.filter((window) => !window.startsWith("1:")), "a day out of a run");
  for (const cell of ["Daily except 5-8", "except Fri 5-8", "Daily except Fri, Sat 5-8", "Daily 5-8 except Fri 10-12"]) {
    assert.equal(parseListSheetHours(cell), null, `an exception that cannot be read is no hours, never a guess: ${cell}`);
  }

  // 🔴 "DAILY" MEANS WHAT THE REST OF THE CELL ALLOWS (code review, 23 Dec 2026). It opened the closed Friday.
  for (const cell of ["يوميا من السبت الى الخميس 5-8 م", "Daily, Sat - Thu 5-8", "Sat to Thu daily 5-8", "Daily 5-8, Sat to Thu"]) {
    assert.deepEqual(windows(cell), satToThu, `daily beside a run is the run: ${cell}`);
  }
  assert.deepEqual(windows("Sat, Mon, Wed daily 5-8"), ["1:1020-1200", "3:1020-1200", "6:1020-1200"], "and beside a list, the list");
  for (const cell of ["كل يوم 5-8 م", "كل الأيام 5-8 م", "Every day 5-8"]) assert.deepEqual(windows(cell), everyDay, `two words for daily: ${cell}`);
  assert.deepEqual(windows("كل يوم سبت 5-8 م"), ["6:1020-1200"], "but every Saturday is Saturday");

  // 🔴 A CLOSED DAY, HOWEVER IT IS SAID, IS NEVER OPEN.
  for (const cell of [
    "Daily 5-8, Fri off", "Daily 5-8 Fri closed", "Daily, Fri closed 5-8", "Fri off, Sat to Thu 5-8", "Sat to Thu 5-8 Fri off", "Daily but Fri 5-8", "Daily without Fri 5-8",
    "يوميا 5-8 م والجمعة اجازة", "يوميا واجازة الجمعة 5-8 م", "يوميا معدا الجمعة 5-8 م", "يوميا غير الجمعة 5-8 م", "يوميا بدون الجمعة 5-8 م", "كل يوم ما عدا الجمعة 5-8 م",
  ]) assert.deepEqual(windows(cell), satToThu, `the closed Friday stays closed: ${cell}`);
  for (const cell of ["Daily minus Fri 5-8", "Daily 5-8, Fri"]) assert.equal(parseListSheetHours(cell), null, `daily beside one day with no hours of its own is nothing: ${cell}`);
  const sunToThu = satToThu.filter((window) => !window.startsWith("6:"));
  for (const cell of ["Daily 5-8 except Fri, Sat", "Daily 5-8, except Fri, Sat", "Daily 5-8, Fri and Sat off"]) assert.deepEqual(windows(cell), sunToThu, `both closed days: ${cell}`);
  assert.deepEqual(windows("Sat - Thu 5-8 except Mon, Wed"), ["0:1020-1200", "2:1020-1200", "4:1020-1200", "6:1020-1200"], "the day after the comma too");

  // 🔴 A DAY WITH ITS OWN HOURS KEEPS ONLY THOSE, when "daily" or a run had filled it.
  assert.deepEqual(windows("Daily 5-8, Fri 10-12"), [...satToThu.slice(0, 5), "5:600-720", "6:1020-1200"], "Friday's own hours alone");
  assert.deepEqual(windows("Sat to Thu 5-8, Mon 10-12"), satToThu.map((window) => (window.startsWith("1:") ? "1:600-720" : window)), "and Monday's inside a run");
  assert.deepEqual(windows("Sat to Thu 10-12, Sat to Thu 5-8").length, 12, "while a run written twice is two sittings a day");

  // 🔴 AN EVENING THAT CLOSES AFTER MIDNIGHT STAYS AN EVENING.
  assert.deepEqual(windows("Sat 8-10 PM and 11-1"), ["6:1200-1320", "6:1380-1500"], "11-1 after an evening is the night");
  assert.deepEqual(windows("السبت 7-9 م و 10-1"), ["6:1140-1260", "6:1320-1500"], "in Arabic too");
  assert.deepEqual(windows("Sat 5-8 PM and 10-12 AM"), ["6:1020-1200", "6:1320-1440"], "and a midnight written as 12 AM after an evening");
  assert.deepEqual(windows("Sat 9-12 and 10-11 PM"), ["6:540-720", "6:1320-1380"], "while an end at noon still turns the mark away");

  // 🔴 ONE MARK ON THE 12 SAYS WHICH HALF OF THE DAY THE RANGE IS IN.
  for (const cell of ["Sat 9-12 AM", "السبت 9-12 ص"]) assert.deepEqual(windows(cell), ["6:540-720"], `a morning ends at noon: ${cell}`);
  for (const cell of ["Sat 8-12 PM", "السبت 8-12 م"]) assert.deepEqual(windows(cell), ["6:1200-1440"], `an evening ends at midnight: ${cell}`);
  assert.deepEqual(windows("Sat 8:00 PM - 12:00 AM"), ["6:1200-1440"], "and a start with its own mark is read as written");

  // Every word that joins two days joins two hours.
  for (const word of ["to", "until", "till", "til", "through", "thru", "الى", "حتى", "لغاية", "لحد", "ل"]) {
    assert.deepEqual(windows(`Sat 5 ${word} 8`), ["6:1020-1200"], `hours joined by ${word}`);
    assert.deepEqual(windows(`Sat ${word} Thu 5-8`), satToThu, `days joined by ${word}`);
  }
  // The other spellings of a day.
  assert.deepEqual(windows("من السبت للخميس 5-8 م"), satToThu, "to and Thursday in one word");
  assert.deepEqual(windows("Sat - Thurs 5-8"), satToThu, "Thurs");
  assert.deepEqual(windows("Tues, Weds, Thur 5-8"), ["2:1020-1200", "3:1020-1200", "4:1020-1200"], "Tues, Weds and Thur");

  // A slip, not an overlap the SFE should be told about — and `parseTimings` would refuse the whole
  // cell for "the same time twice", which would cost the row its hours over a double paste.
  assert.deepEqual(windows("Sat 5-8, Saturday 5-8"), ["6:1020-1200"], "the same day and window twice is one window");

  // 🔴 (a) — null is the ordinary answer, and it is the SAME answer for empty and for unreadable.
  assert.equal(parseListSheetHours(""), null, "an empty cell");
  assert.equal(parseListSheetHours("   "), null, "a cell holding only space");
  assert.equal(parseListSheetHours(null), null, "a cell nobody filled");
  assert.equal(parseListSheetHours("ask the rep"), null, "a sentence with no time in it");
  assert.equal(parseListSheetHours("Sat"), null, "a day with no hour at all");
  assert.equal(parseListSheetHours(42), null, "and a number Excel turned a time into is not read as a clinic's evening");
}

// ── `parseTimings` is the only authority ─────────────────────────────────────────────────────────
function checkOneAuthority(): void {
  // Everything this returns is something the rep's own phone and the server would both accept.
  for (const cell of ["Sat 5:00 PM - 8:00 PM", "Sat, Mon, Tue 17:00-20:00", "السبت والاثنين 5-8 م", "Sat 10-12, 5-8"]) {
    const timings = parseListSheetHours(cell);
    assert.ok(timings, `${cell} reads`);
    if (!timings) continue;
    const rechecked = parseTimings(
      timings.map((timing) => ({
        end: timing.endMinute === null ? "" : `${String(Math.floor(timing.endMinute / 60) % 24).padStart(2, "0")}:${String(timing.endMinute % 60).padStart(2, "0")}`,
        season: timing.season,
        start: `${String(Math.floor(timing.startMinute / 60)).padStart(2, "0")}:${String(timing.startMinute % 60).padStart(2, "0")}`,
        weekday: timing.weekday,
      })),
    );
    assert.equal(rechecked.ok, true, `and ${cell} is still valid to the module's own parser: ${rechecked.ok ? "" : rechecked.error}`);
  }

  // A cell the module's rules refuse comes back null rather than half-read: five windows in one day is
  // over the limit `parseTimings` sets, and this file must not invent a looser one of its own.
  assert.equal(parseListSheetHours("Sat 8-9, 10-11, 12-13, 14-15, 16-17"), null, "a cell the module's own parser refuses reads as nothing");

  const source = stripComments(readFileSync("src/lib/phoenix-crm/list-sheet-hours.ts", "utf8"));
  assert.match(source, /parseTimings\(/, "the parser hands its reading to parseTimings");
  for (const invented of ["TIMING_WINDOWS_MAX", "MAX_WINDOWS", "overlap", "TOO_LONG"]) {
    assert.ok(!source.includes(invented), `and holds no second opinion of its own about ${invented}`);
  }

  // 🔴 (e) — it reads hours out of a cell, and it can never read a position out of one.
  //
  // Matched on WORD boundaries, not as substrings: the first spelling of this assertion read `lat` and
  // `lon` as substrings and fired on the parser's own `later` and `lonePattern`, which is a red test
  // over nothing and the fastest way to get an assertion deleted rather than fixed.
  for (const forbidden of [/\blat\b/i, /latitude/i, /\blon\b/i, /longitude/i, /brick/i, /address/i, /area_?code/i, /\bregion/i, /photo/i, /accuracy/i]) {
    assert.ok(
      !forbidden.test(source),
      `the hours parser must never learn about ${forbidden} — a place's position is captured at the door, never typed`,
    );
  }
}

// ── What the sheet PRINTS is what the sheet READS ─────────────────────────────────────────────────
function checkRoundTrip(): void {
  // The download prints a customer's known hours with `weekTimingsText`, and an SFE who leaves that cell
  // alone must upload the same hours back. If these two ever drift, re-uploading an untouched sheet
  // quietly rewrites every clinic's evening — and nothing else in the system would notice.
  for (const cell of ["Sat 5:00 PM - 8:00 PM, Mon 6:00 PM", "Sat, Mon, Tue 17:00-20:00", "Sat 10-12, 5-8", "Sat 22:00 - 1:00"]) {
    const first = parseListSheetHours(cell);
    assert.ok(first, `${cell} reads`);
    if (!first) continue;
    const printed = weekTimingsText(first, false);
    assert.deepEqual(
      parseListSheetHours(printed),
      first,
      `what the sheet prints for "${cell}" (${printed}) reads back as the same hours`,
    );
  }
}

export function runPhoenixCrmListSheetHoursTests() {
  checkFolding();
  checkHourToken();
  checkWeekday();
  checkCells();
  checkOneAuthority();
  checkRoundTrip();
}
