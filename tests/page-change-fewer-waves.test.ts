import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

// 2026-10-23, every page change under 1 second. Two reads that waited on an answer they did not need
// now start beside it:
//
//   • the visit day (src/lib/phoenix-crm/server/visits.ts `loadVisitDay`) read its rows, THEN the day's
//     activities, start and product managers, THEN the recordings — three waves. The day reads need only
//     the seat and the date, so they start beside the rows, and the recordings go with the names: two.
//     Since 18 Dec 2026 the recordings (read by the territory and the day) and the territory's own names
//     start beside the rows too, so nothing waits on the rows but a name from outside the territory.
//   • the messages list (src/lib/internal-messages/service.ts `listInternalMessagesForViewer`) resolved
//     the sender, THEN asked for the messages — two waves. It now asks with the session's own ids beside
//     the lookup, and uses those rows only when the lookup resolves to the very same filters: one.
//
// Nothing on a screen changes, so nothing on a screen catches either of them slipping back into a
// wave of its own — or the messages shortcut ever answering with rows the resolved viewer would not
// have read. These are that signal.

function source(path: string): string {
  return stripComments(readFileSync(path, "utf8").replace(/\r\n/g, "\n"));
}

/** A top-level function's text, from its declaration to the first column-0 closing brace. */
function functionBody(text: string, declaration: string): string {
  const start = text.indexOf(declaration);
  assert.ok(start >= 0, `${declaration} must still exist`);
  const rest = text.slice(start);
  const end = rest.indexOf("\n}\n");
  return rest.slice(0, end > 0 ? end : rest.length);
}

function assertBefore(text: string, first: string, second: string, message: string): void {
  const a = text.indexOf(first);
  const b = text.indexOf(second);
  assert.ok(a >= 0, `${message} — missing: ${first}`);
  assert.ok(b >= 0, `${message} — missing: ${second}`);
  assert.ok(a < b, message);
}

function awaitsIn(text: string): number {
  return (text.match(/\bawait\b/g) ?? []).length;
}

export async function runPageChangeFewerWavesTests(): Promise<void> {
  // ── the visit day: two waves, not three ──────────────────────────────────────────────────────
  {
    const day = functionBody(source("src/lib/phoenix-crm/server/visits.ts"), "export async function loadVisitDay(");
    assert.match(day, /const rowsRead = loadVisitRows\(seat\.seatId, isTest, date\);/, "the visit rows start without being awaited on the spot");
    for (const early of [
      "loadDayActivitiesOn(seat.seatId, isTest, date)",
      "loadDayActivityOn(ownSeat, isTest, date, viewer.hrId)",
      "productManagerRolesFor(viewer.org, seat.seatId)",
      "loadDayStartOn(seat.seatId, isTest, date)",
    ]) {
      assertBefore(day, early, "await rowsRead", `${early} starts beside the visit rows, never after them`);
    }
    assert.match(day, /dayReads\.catch\(\(\) => undefined\);/, "an early read's failure is handled the moment it starts, so it never goes unhandled while the rows are read");
    // 18 Dec 2026, "speed up the day read": the recordings and the territory's names no longer wait for the rows.
    for (const early of ["loadDayRecordingRows(seat.seatId, isTest, date)", "loadPeopleNames(territoryNames)"]) {
      assertBefore(day, early, "await rowsRead", `HEADLINE: ${early} starts beside the visit rows, never after them`);
    }
    assert.match(day, /recordingsRead\.catch\(\(\) => undefined\);/, "the early recordings read is handled the moment it starts");
    assert.match(day, /territoryNamesRead\.catch\(\(\) => undefined\);/, "and so is the early names read");
    assert.doesNotMatch(day, /loadRecordingsByVisit\(/, "the recordings are never asked for by the rows' ids again — that was the second wave");
    assert.match(
      day,
      /recordingsByVisitFrom\(recordingRows, new Set\(rows\.map\(\(row\) => String\(row\.id\)\)\)\)/,
      "the territory's recordings are kept only for the day's own visits",
    );
    assert.match(
      day,
      /othersOnVisits\.length > 0 \? loadPeopleNames\(othersOnVisits\) : null/,
      "only a visit naming somebody outside the territory asks for a name after the rows",
    );
    assert.match(day, /return Boolean\(key\) && !named\.has\(key\);/, "an empty person on a visit (no manager) never triggers that read");
    assert.match(
      day,
      /await Promise\.all\(\[\s*Promise\.all\(\[territoryNamesRead,[\s\S]*?\),\s*recordingsRead\.then\([\s\S]*?\),\s*dayReads,\s*\]\)/,
      "the names, the recordings and the early day reads are awaited together, after the rows",
    );
    assert.equal(awaitsIn(day), 2, "HEADLINE: the visit day waits twice — the rows, then everything that needs them — never a third wave");

    // The read beside the rows must find exactly what the read by visit id found: the day's own territory, its own
    // world, and every recording claimed from the day before the visit's day onward (the claim is made at the save).
    const dayRecordings = functionBody(source("src/lib/phoenix-crm/server/visit-recordings.ts"), "export async function loadDayRecordingRows(");
    assert.match(dayRecordings, /\.eq\("seat_id", seatId\)/, "the recordings beside the rows are the day's own territory's");
    assert.match(dayRecordings, /\.eq\("is_test", isTest\)/, "in the day's own world, never a test row on a real day");
    assert.match(dayRecordings, /\.not\("visit_id", "is", null\)/, "only recordings already stamped onto a visit");
    assert.match(dayRecordings, /\.gte\("claimed_at", `\$\{dayBefore\(date\)\}T00:00:00Z`\)/, "from a whole day before the visit day, so no time zone cuts one off");
    assert.doesNotMatch(dayRecordings, /\.(lt|lte)\("claimed_at"/, "and with NO upper bound: a visit sent later, once the signal is back, is claimed later");
    assert.match(dayRecordings, /cursorColumn: "path"/, "paged on path, the table's key, because it has no id");

    // And the territory's rows are cut down to the day's own visits, with the same reading of each row as before.
    const { recordingsByVisitFrom } = await import("../src/lib/phoenix-crm/server/visit-recordings.ts");
    const kept = recordingsByVisitFrom(
      [
        { path: "a", visit_id: "v-today", seconds: 42, deleted_at: null, review_status: "approved" },
        { path: "b", visit_id: "v-other-day", seconds: 30, deleted_at: null, review_status: "approved" },
        { path: "c", visit_id: "v-deleted", seconds: 12, deleted_at: "2026-12-16T10:00:00Z", review_status: "odd" },
        { path: "d", visit_id: null, seconds: 5, deleted_at: null, review_status: "approved" },
      ],
      new Set(["v-today", "v-deleted"]),
    );
    assert.deepEqual([...kept.keys()].sort(), ["v-deleted", "v-today"], "HEADLINE: only the day's own visits keep a recording");
    assert.deepEqual(kept.get("v-today"), { seconds: 42, reviewStatus: "approved" });
    assert.deepEqual(kept.get("v-deleted"), { seconds: null, reviewStatus: "pending" }, "a deleted recording has no length, an unknown review reads pending");
  }

  // ── the messages list: one wave, and never another viewer's rows ─────────────────────────────
  {
    const list = functionBody(source("src/lib/internal-messages/service.ts"), "export async function listInternalMessagesForViewer(");
    assert.match(
      list,
      /const sessionFilters = viewerFilters\(\{ hrId: normalizeHrId\(access\.hrId\), loginId: cleanText\(access\.loginId\) \|\| null \}\);/,
      "the early read is scoped to the session's OWN ids, and to nothing else",
    );
    assertBefore(list, "const senderLookup = resolveSender(access);", "readMessageRows(sessionFilters)", "the sender lookup starts first");
    assertBefore(list, "readMessageRows(sessionFilters)", "await senderLookup", "HEADLINE: the messages are asked for beside the sender lookup, never after it");
    assert.doesNotMatch(list, /await resolveSender\(/, "the list never waits on the lookup before it starts reading");
    assert.match(
      list,
      /earlyRows && sessionFilters\.join\(","\) === filters\.join\(","\) \? await earlyRows : null/,
      "the early rows are used ONLY when the resolved viewer's filters are the very same strings",
    );
    assert.match(list, /\(error: unknown\) => \(\{ rows: null, error \}\)/, "the early read's failure is held as a value, never dropped");
    assert.match(list, /if \(early && early\.rows === null\) throw early\.error;/, "and raised when its rows are the ones used");
    assert.match(list, /early\?\.rows \?\? \(await readMessageRows\(filters\)\)/, "a mismatch reads the list again with the resolved filters, exactly as before");
    assert.match(list, /rows\.map\(\(row\) => mapMessage\(row, sender\)\)/, "every row is mapped with the RESOLVED sender, as before");
    assertBefore(list, "try {", "await earlyRows", "a missing messages table still degrades to an empty list on the early path too");
    assertBefore(list, "if (filters.length === 0) return { messages: [], unreadCount: 0 };", "await earlyRows", "an identity with no filter still answers empty before any rows are used");
  }

  // ── the rep's day page: leave and the visits in full start beside the day (2026-10-31) ──────────
  // "fix the slowest five pages": the Phoenix CRM day page waited for the day, THEN for leave, THEN for
  // the full-visit table — seven waves for reads that needed only the seat and the date.
  {
    const detail = functionBody(source("src/lib/phoenix-crm/server/day-detail.ts"), "export async function loadPhoenixCrmDayDetail(");
    assertBefore(detail, "resolveVisitDayAddress(viewer, raw)", "readDayLeave(", "the day's address is settled first, with no read and the same refusal");
    for (const early of [
      "readDayLeave(address.seat.occupantHrId, address.date)",
      "readVisitsInFull(viewer, address)",
      // The private calendar's entries (owner, 2026-11-27) need only the seat and the date too.
      "readDayPrivateCalendarEntries(address.seat.occupantHrId, address.date, address.isTest)",
    ]) {
      assertBefore(detail, early, "await loadVisitDay(viewer, raw)", `HEADLINE: ${early} starts beside the day, never after it`);
    }
    assert.match(
      detail,
      /await Promise\.all\(\[leaveRead, visitsInFullRead, privateCalendarRead\]\)/,
      "and all three are awaited together once the day is in",
    );
    const visits = functionBody(source("src/lib/phoenix-crm/server/visits.ts"), "export async function loadVisitDay(");
    assert.match(visits, /resolveVisitDayAddress\(viewer, raw\)/, "the visit day clamps its date through the same helper, so the two never disagree on which day");
  }
}
