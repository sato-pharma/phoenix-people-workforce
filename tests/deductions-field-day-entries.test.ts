import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import { withStandIn, type StandIn } from "./support/postgrest-transaction-stand-in.ts";

import {
  fieldDayEntryActivityLabel,
  groupFieldDayEntries,
  loadFieldDayEntries,
  type FieldDayEntryCandidate,
  type FieldDayEntryRow,
} from "../src/lib/deductions/field-day-entries.ts";
import { FIELD_DAY_REVIEW_SOURCE_SYSTEM } from "../src/lib/deductions/types.ts";

/**
 * WHAT WAS ENTERED ON A FLAGGED DAY (owner, 2026-12-09, reading the Other tab of Deductions):
 *   "in deduction module in others show me the type of the admin work they entered and if their a
 *    comment also show me"
 *
 * A flagged day said only "Admin work recorded in Phoenix CRM for half a day (Monday)". What is pinned:
 *   1. the entry behind a flagged day is found by PERSON and DAY — the kind as words, whole or half
 *      day, and the comment exactly as typed; a comment never typed is null, never an empty string;
 *   2. only a field-day-review row is answered, and only from that person's own day;
 *   3. the loader reads real entries only, makes NO read when the list holds no flagged day, and THROWS
 *      on a failed read — the route then says so instead of printing "No comment written";
 *   4. the screen prints it in the row's own Reason cell, on the desktop table and the phone card, and
 *      each line of the comment takes its own direction.
 */

const SUNDAY = "2026-11-08";
const MONDAY = "2026-11-09";

function flagged(overrides: Partial<FieldDayEntryCandidate> = {}): FieldDayEntryCandidate {
  return {
    dates: [MONDAY],
    employeeHrId: "CN-0013",
    employeeHrIdCompact: "cn0013",
    id: "flag-1",
    sourceSystem: FIELD_DAY_REVIEW_SOURCE_SYSTEM,
    ...overrides,
  };
}

function activity(overrides: Partial<FieldDayEntryRow> = {}): FieldDayEntryRow {
  return {
    activity_date: MONDAY,
    activity_type: "admin_work",
    half_day: true,
    id: "a-1",
    note: "Admin work am \nSales and forecast",
    rep_hr_id: "CN-0013",
    ...overrides,
  };
}

function theEntryIsFound(): void {
  // The kind as Phoenix CRM names it, how much of the day, and the comment as typed.
  const found = groupFieldDayEntries([flagged()], [activity()]);
  assert.deepEqual(found.get("flag-1"), [
    { activity: "Admin work", comment: "Admin work am \nSales and forecast", date: MONDAY, recordedFor: "Half day" },
  ]);

  // A whole day, and a comment that was never typed: null, so the screen can say "No comment written".
  for (const note of [null, "", "   \n "]) {
    const none = groupFieldDayEntries([flagged()], [activity({ half_day: false, note })]);
    assert.deepEqual(none.get("flag-1"), [{ activity: "Admin work", comment: null, date: MONDAY, recordedFor: "Whole day" }]);
  }
  // A half-day mark that is missing is a whole day, as the rule itself reads it.
  assert.equal(groupFieldDayEntries([flagged()], [activity({ half_day: null })]).get("flag-1")?.[0]?.recordedFor, "Whole day");

  // An Arabic comment travels untouched — no trimming inside it, no re-ordering.
  const arabic = "استلام بضاعه\nوطلب اوردر من صيدليه كهرباء الحلميه";
  assert.equal(groupFieldDayEntries([flagged()], [activity({ note: `  ${arabic}  ` })]).get("flag-1")?.[0]?.comment, arabic);

  // The person is matched by the compact id: the same HR id in another spelling is the same person.
  for (const spelling of ["cn-0013", "CN0013", " cn0013 "]) {
    assert.equal(groupFieldDayEntries([flagged()], [activity({ rep_hr_id: spelling })]).size, 1, `${spelling} is the same person`);
  }
  // A row that carries only the HR id as written is still found.
  assert.equal(groupFieldDayEntries([flagged({ employeeHrIdCompact: null })], [activity()]).size, 1);

  // A meeting flagged off a Thursday reads its own kind and comment — the block is not admin-only.
  const meeting = groupFieldDayEntries([flagged()], [activity({ activity_type: "group_meeting", half_day: false, note: "Cycle meeting" })]);
  assert.deepEqual(meeting.get("flag-1"), [{ activity: "Group meeting", comment: "Cycle meeting", date: MONDAY, recordedFor: "Whole day" }]);

  // Several kinds on one day read in the order Phoenix CRM lists them (Meeting before Admin work).
  const several = groupFieldDayEntries(
    [flagged()],
    [activity({ id: "a-2" }), activity({ activity_type: "meeting", id: "a-3", note: null })],
  );
  assert.deepEqual(
    several.get("flag-1")?.map((entry) => entry.activity),
    ["Meeting", "Admin work"],
  );

  // A kind is always words. A key Phoenix CRM no longer lists is spelled out, never printed raw.
  assert.equal(fieldDayEntryActivityLabel("admin_work"), "Admin work");
  assert.equal(fieldDayEntryActivityLabel("health_day"), "Health day");
  assert.equal(fieldDayEntryActivityLabel("field_coaching_day"), "Field coaching day");
  assert.equal(fieldDayEntryActivityLabel(null), "Day activity");
  for (const key of ["admin_work", "group_meeting", "field_coaching_day"]) {
    assert.ok(!fieldDayEntryActivityLabel(key).includes("_"), `${key} never reaches the screen as a code`);
  }
}

function onlyTheFlaggedDayIsAnswered(): void {
  // Another person's entry on the same day is not his.
  assert.equal(groupFieldDayEntries([flagged()], [activity({ rep_hr_id: "PD-0010" })]).size, 0);
  // His own entry on another day is not this day's.
  assert.equal(groupFieldDayEntries([flagged()], [activity({ activity_date: SUNDAY })]).size, 0);
  // A flagged day nothing was recorded on (fewer than three PM visits, a rejected leave) has no entry.
  assert.equal(groupFieldDayEntries([flagged()], []).size, 0);

  // Every OTHER deduction is left alone, whatever its day holds: a hand-entered day, a holiday bridge.
  for (const sourceSystem of ["daily_day_review", "holiday_bridge", "manual_hr", "crm_visits_mirror", null]) {
    assert.equal(groupFieldDayEntries([flagged({ sourceSystem })], [activity()]).size, 0, `${sourceSystem} is not a flagged day`);
  }

  // Two flagged days of two people each get their own entry and nothing of the other's.
  const two = groupFieldDayEntries(
    [flagged(), flagged({ employeeHrId: "PD-0010", employeeHrIdCompact: "pd0010", id: "flag-2" })],
    [activity(), activity({ id: "a-9", note: "Kol list review", rep_hr_id: "PD-0010" })],
  );
  assert.equal(two.get("flag-1")?.[0]?.comment, "Admin work am \nSales and forecast");
  assert.equal(two.get("flag-2")?.[0]?.comment, "Kol list review");

  // A row with incomplete facts is skipped, never guessed onto somebody.
  for (const broken of [{ rep_hr_id: null }, { activity_date: null }, { activity_type: "  " }]) {
    assert.equal(groupFieldDayEntries([flagged()], [activity(broken)]).size, 0);
  }
}

async function theLoader(): Promise<void> {
  const tables = {
    phoenix_crm_day_activities: [
      { ...activity(), is_test: false },
      // A test persona mirrors a real person's HR id: its entry is never the real person's.
      { ...activity({ id: "a-test", note: "TEST ENTRY" }), is_test: true },
      { ...activity({ activity_date: SUNDAY, id: "a-other-day", note: "another day" }), is_test: false },
    ],
  };

  // The flagged day reads its real entry — and only that one.
  const standIn: StandIn = { tables };
  await withStandIn(standIn, async (seen) => {
    const found = await loadFieldDayEntries([flagged(), flagged({ id: "plain", sourceSystem: "holiday_bridge" })]);
    assert.deepEqual(found.get("flag-1"), [
      { activity: "Admin work", comment: "Admin work am \nSales and forecast", date: MONDAY, recordedFor: "Half day" },
    ]);
    assert.equal(found.has("plain"), false);
    const reads = seen.filter((request) => request.table === "phoenix_crm_day_activities");
    assert.equal(reads.length, 1, "one read for the whole tab");
    assert.equal(reads[0]?.method, "GET", "it only reads");
    assert.equal(reads[0]?.params.get("is_test"), "eq.false", "real entries only");
    assert.equal(reads[0]?.params.get("activity_date"), `in.(${MONDAY})`, "only the flagged days are asked for");
  });

  // No flagged day in the list → no request at all: the other tabs pay nothing.
  await withStandIn({ tables }, async (seen) => {
    const none = await loadFieldDayEntries([flagged({ sourceSystem: "holiday_bridge" }), flagged({ id: "x", sourceSystem: "manual_hr" })]);
    assert.equal(none.size, 0);
    assert.equal(seen.length, 0, "a tab with no flagged day reads nothing");
    assert.equal((await loadFieldDayEntries([])).size, 0);
    assert.equal(seen.length, 0);
  });

  // A failed read THROWS — it must never come back as "nothing was entered".
  await withStandIn(
    { failReads: { phoenix_crm_day_activities: { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 } }, tables },
    async () => {
      await assert.rejects(() => loadFieldDayEntries([flagged()]));
    },
  );
}

function theWiring(): void {
  const route = stripComments(readFileSync("app/api/admin/deductions/candidates/route.ts", "utf8"));
  assert.ok(route.includes("loadFieldDayEntries(candidates)"), "the screen's own route reads the entries");
  assert.ok(route.includes("dayEntries: dayEntries.entries.get(candidate.id) ?? []"), "each row carries its own entries");
  assert.ok(route.includes("dayEntriesUnavailable: dayEntries.failed"), "a failed read is said to the screen");
  assert.ok(route.includes('logError("deductions_field_day_entries_unreadable"'), "and recorded");
  // The permission check still comes first: nothing is read for a caller who may not read deductions.
  assert.ok(
    route.indexOf('assertPermission(access, "deductions", "read")') < route.indexOf("loadFieldDayEntries(candidates)"),
    "the access check runs before the read",
  );

  // The money readers do not pay for it: the list every publish, export and payroll path calls is untouched.
  const service = stripComments(readFileSync("src/lib/deductions/service.ts", "utf8"));
  assert.ok(!service.includes("field-day-entries"), "listCandidatesForMonth does not read the entries");
  // And it decides nothing: the rule and the connector never read a comment.
  for (const file of ["src/lib/deductions/field-day-review.ts", "src/lib/deductions/connectors/field-day-review.ts"]) {
    const source = stripComments(readFileSync(file, "utf8"));
    assert.ok(!source.includes("field-day-entries"), `${file} never reads the comment`);
    assert.ok(!/\bnote\b/.test(source.replace(/notes/g, "")), `${file} judges the kind and the half-day mark, never the note`);
  }

  const screen = stripComments(readFileSync("src/components/admin/deductions-workspace.tsx", "utf8"));
  // The browser bundle takes the TYPE only — the loader reads the database.
  assert.ok(screen.includes('import type { FieldDayEntry } from "@/lib/deductions/field-day-entries.ts";'));
  assert.ok(!/import \{[^}]*\} from "@\/lib\/deductions\/field-day-entries\.ts"/.test(screen), "never a value import of the loader's file");
  // Desktop table and phone card both print it.
  assert.equal(screen.split("<RowDayEntries row={row} unavailable={dayEntriesUnavailable} />").length - 1, 2, "the table cell and the phone card");
  // In the row's own Reason cell, right under the reason.
  const reasonCell = screen.indexOf('{row.reason ?? "—"}');
  assert.ok(reasonCell > 0 && screen.indexOf("<RowDayEntries", reasonCell) - reasonCell < 120, "under the reason, in the same cell");
  // The kind, how much of the day, the comment — and the two honest absences.
  const block = screen.slice(screen.indexOf("function RowDayEntries("), screen.indexOf("function decisionButtonTone("));
  assert.ok(block.length > 200, "the block was found");
  assert.ok(block.includes("if (!isFieldDayReviewRow(row)) return null;"), "only on a flagged day");
  assert.ok(block.includes("{entry.activity} · {entry.recordedFor}"));
  assert.ok(block.includes("Entered in Phoenix CRM") && block.includes("Comment"));
  assert.ok(block.includes("No comment written."), "a day with no comment says so");
  assert.ok(block.includes("could not be read just now"), "a failed read never reads as no comment");
  // Each line of a mixed Arabic and English comment takes its own direction; nothing is cut.
  assert.ok(block.includes('dir="auto"') && block.includes("entry.comment.split(/\\r?\\n/)"), "direction is per line");
  assert.ok(!/truncate|line-clamp|text-ellipsis|overflow-hidden/.test(block), "the comment wraps, it is never cut");
  assert.ok(!/rounded/.test(block), "square edges");
}

export async function runDeductionsFieldDayEntriesTests(): Promise<void> {
  theEntryIsFound();
  onlyTheFlaggedDayIsAnswered();
  await theLoader();
  theWiring();
}
