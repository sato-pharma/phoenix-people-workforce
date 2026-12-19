import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PLAN_EDIT_WAITING_STATUSES } from "../src/lib/phoenix-crm/plan-edit-rules.ts";
import { PLAN_DAY_COLUMNS, PLAN_STATUSES_WITH_SENT_DAYS } from "../src/lib/phoenix-crm/server/plan-day-status.ts";
import { PLAN_EDIT_REQUEST_COLUMNS } from "../src/lib/phoenix-crm/server/plan-edits.ts";
import { REQUEST_COLUMNS } from "../src/lib/phoenix-crm/server/list.ts";
import { TEAM_TODAY_VISIT_COLUMNS } from "../src/lib/phoenix-crm/server/team.ts";
import { inChunkOrder, TEAM_BOARD_CHUNKS, teamBoardRowsOf } from "../src/lib/phoenix-crm/server/team-board-rows.ts";
import { UNPLANNED_COLUMNS, UNPLANNED_WAITING_STATUSES } from "../src/lib/phoenix-crm/server/unplanned.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The Team tab's first wave in one call (owner, 19 Dec 2026: "Fold the reads").
 *
 * Measured on production that day: every big Team tab read ran inside a 3-second burst of about 68 database
 * requests, and the database's ~12 connections made each one wait about a second for 0.17 s of work. The
 * first wave alone was 19 requests for the Super Admin. `phoenix_crm_team_board_rows` answers the same rows
 * in one call:
 *
 *   1. The function: read-only, SECURITY DEFINER on `public`, executable by the service role alone.
 *   2. Every section selects every column of the read it replaces — the TS column lists and the SQL
 *      cannot drift apart — with the same filters the separate reads had.
 *   3. The rows come back in the order the chunked keyset reads produced (inChunkOrder), so the counts and
 *      the stable sorts after them cannot tell which door the rows came through.
 *   4. loadTeamView asks it once and hands each section to the loader that used to read it; a failed call
 *      leaves each loader reading for itself, exactly as before.
 */

const MIGRATION = "supabase/migrations/20261219045039_phoenix_crm_team_board_rows.sql";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = (path: string) => stripComments(read(path)).replace(/\r\n/g, "\n");

/** A PostgREST select's top-level names: plain columns as they are, an embed by its alias. */
function topLevelNames(select: string): string[] {
  const names: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of select) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      names.push(current);
      current = "";
    } else current += char;
  }
  names.push(current);
  return names.map((part) => part.trim().split(/[:(]/)[0].trim()).filter(Boolean);
}

/** One section of the function's json_build_object, from its key to the next top-level key. */
function section(sql: string, key: string, next: string | null): string {
  const start = sql.indexOf(`'${key}', (`);
  assert.ok(start >= 0, `the function answers a '${key}' section`);
  const end = next ? sql.indexOf(`'${next}', `, start + 1) : sql.length;
  assert.ok(end > start, `the '${key}' section ends before '${next}'`);
  return sql.slice(start, end);
}

function assertSelects(body: string, columns: string, what: string): void {
  for (const name of topLevelNames(columns)) {
    assert.match(body, new RegExp(`\\.${name}\\b|\\bas ${name}\\b`), `${what} selects ${name}, as the read it replaces did`);
  }
}

export function runPhoenixCrmTeamBoardRowsTests(): void {
  const sql = read(MIGRATION);

  // ── 1. The function ─────────────────────────────────────────────────────────────────────────────
  {
    assert.match(sql, /create or replace function public\.phoenix_crm_team_board_rows\(/);
    assert.match(sql, /returns json\s+language sql\s+stable\s+security definer\s+set search_path to 'public'/, "read-only and pinned to public");
    assert.doesNotMatch(sql.replace(/^--.*$/gm, ""), /\b(insert|update|delete)\b/i, "it writes nothing");
    assert.match(sql, /revoke execute on function public\.phoenix_crm_team_board_rows\([^)]*\) from public, anon, authenticated;/);
    assert.match(sql, /grant execute on function public\.phoenix_crm_team_board_rows\([^)]*\) to service_role;/);
  }

  // ── 2. Every section selects every column of the read it replaces, with its filters ───────────
  {
    const requests = section(sql, "requests", "unplanned");
    assertSelects(requests, REQUEST_COLUMNS, "the waiting requests");
    assert.match(requests, /lr\.is_test = p_is_test and lr\.status = 'pending'/, "waiting requests only, in the world asked");

    const unplanned = section(sql, "unplanned", "plan_edits");
    assertSelects(unplanned, UNPLANNED_COLUMNS, "the waiting off-plan visits");
    for (const nested of ["name", "list_type", "speciality", "customer_type", "photo_path", "location_flag", "products", "manager_hr_id", "senior_hr_id", "product_manager_hr_id"]) {
      assert.match(unplanned, new RegExp(`\\.${nested}\\b`), `the off-plan visit's nested ${nested} is answered`);
    }
    assert.match(unplanned, /co\.hr_id, co\.position from public\.phoenix_crm_visit_companions co where co\.visit_id = vi\.id/, "with its companions");
    assert.match(unplanned, /uv\.status = any\(p_unplanned_statuses\)/);

    const planEdits = section(sql, "plan_edits", "day_starts");
    assertSelects(planEdits, PLAN_EDIT_REQUEST_COLUMNS, "the waiting week edits");
    assert.match(planEdits, /pe\.status = any\(p_plan_edit_statuses\)\s+and pe\.week_start >= p_last_live_week/, "of the weeks still live");

    const dayStarts = section(sql, "day_starts", "plans");
    assert.match(dayStarts, /ds\.seat_id, ds\.started_at/);
    assert.match(dayStarts, /ds\.started_on = p_visit_day/);

    const plans = section(sql, "plans", "visits");
    assertSelects(plans, `id, seat_id, ${PLAN_DAY_COLUMNS}`, "the week's plans");
    assert.match(plans, /pl\.week_start = p_week_start\s+and pl\.status = any\(p_plan_statuses\)/);

    const visits = section(sql, "visits", "far_holds");
    assertSelects(visits, TEAM_TODAY_VISIT_COLUMNS, "the day's visits");
    assert.match(visits, /cu\.validated_at/, "with the customer's validation");
    assert.match(visits, /uv\.status from public\.phoenix_crm_unplanned_visits uv where uv\.visit_id = vi\.id/, "and the off-plan approval");
    assert.match(visits, /vi\.visit_date = p_visit_day and vi\.archived_at is null/);

    const farHolds = section(sql, "far_holds", "reversible");
    assert.match(farHolds, /h\.status <> 'approved' and h\.visit_date >= p_visit_day and h\.visit_date <= p_visit_day/, "every territory's unapproved holds of the day, as before");
    assert.doesNotMatch(farHolds, /seat_id/, "the holds were never asked by territory");

    const reversible = sql.slice(sql.indexOf("'reversible', "));
    assert.match(reversible, /case when p_reversible_seat_ids is null then null/, "only the Administrator is answered");
    assert.equal((reversible.match(/is_test = false/g) ?? []).length, 3, "real entries only, never a test one");
    assert.equal((reversible.match(/decided_at >= p_reversible_since/g) ?? []).length, 3, "the last fortnight's decisions");
    assert.match(reversible, /lr\.customer_id is not null/);
    assert.match(reversible, /pe\.status = 'reopened'\s+and pe\.week_start >= p_last_live_week/);
    assert.match(reversible, /pe\.reopened_plan_version/, "the reopening's version, so an untouched week is told apart");
  }

  // ── 3. The order the separate reads produced ────────────────────────────────────────────────────
  {
    const seats = Array.from({ length: 5 }, (_, index) => `s${index}`);
    const rows = [
      { id: "b", seat_id: "s4" },
      { id: "c", seat_id: "s0" },
      { id: "a", seat_id: "s3" },
      { id: "d", seat_id: "s1" },
    ];
    // Chunks of two: [s0, s1], [s2, s3], [s4] — each keyset-ordered by id.
    assert.deepEqual(
      inChunkOrder(rows, seats, 2, "id").map((row) => row.id),
      ["c", "d", "a", "b"],
      "by the chunk the territory fell in, then by key — the order the chunked reads were concatenated in",
    );
    assert.deepEqual(inChunkOrder(rows, seats, 100, "id").map((row) => row.id), ["a", "b", "c", "d"], "one chunk is one keyset order");
    assert.deepEqual(
      inChunkOrder([{ id: "10000000-0000-0000-0000-00000000000a" }, { id: "10000000-0000-0000-0000-000000000009" }].map((row) => ({ ...row, seat_id: "s0" })), seats, 2, "id").map((row) => row.id),
      ["10000000-0000-0000-0000-000000000009", "10000000-0000-0000-0000-00000000000a"],
      "a uuid sorts as its bytes do, digits before letters",
    );
    assert.deepEqual(TEAM_BOARD_CHUNKS, { requests: 100, unplanned: 200, planEdits: 200, reversible: 100 }, "the chunk each separate read walked");

    const ask = { viewer: {} as never, isTest: false, seatIds: seats };
    const answer = teamBoardRowsOf(
      { requests: rows, unplanned: null, plans: [{ id: "p", seat_id: "s1" }], reversible: { requests: [], visits: [], edits: [] } },
      ask,
      { p_reversible_seat_ids: null },
    );
    assert.deepEqual(answer.unplanned, [], "a section the answer lacks is empty, never a crash");
    assert.equal(answer.reversible, null, "no reversals were asked, so none are read off the answer");
    assert.deepEqual(answer.requests.map((row) => row.id), ["a", "b", "c", "d"], "five territories are one chunk of a hundred, so one keyset order");
  }

  // ── 4. The loaders read it once, and a failed call reads each section separately ───────────────
  {
    const board = code("src/lib/phoenix-crm/server/team-board-rows.ts");
    assert.match(board, /\.rpc\("phoenix_crm_team_board_rows", args\)/);
    assert.match(board, /catch \(error\) \{\s*logError\([\s\S]*?return null;/, "any failure is logged and reads separately");
    assert.match(board, /p_plan_statuses: \[\.\.\.PLAN_STATUSES_WITH_SENT_DAYS\]/);
    assert.match(board, /p_unplanned_statuses: \[\.\.\.UNPLANNED_WAITING_STATUSES\]/);
    assert.match(board, /p_plan_edit_statuses: \[\.\.\.PLAN_EDIT_WAITING_STATUSES\]/);
    assert.match(board, /p_reversible_seat_ids: reversible \? /, "the reversals only for a viewer canOverrideDecision admits");
    assert.deepEqual([...UNPLANNED_WAITING_STATUSES], ["manager_pending", "sfe_pending"]);
    assert.deepEqual([...PLAN_EDIT_WAITING_STATUSES], ["manager_pending", "sfe_pending"]);
    assert.deepEqual([...PLAN_STATUSES_WITH_SENT_DAYS], ["submitted", "approved", "returned"]);

    const team = code("src/lib/phoenix-crm/server/team.ts");
    assert.equal((team.match(/readTeamBoardRows\(/g) ?? []).length, 1, "the Team tab asks it once");
    for (const handOver of [
      /loadReversibleCounts\(viewer, isTest, board\?\.reversible\)/,
      /loadRequestRows\(seatIds, isTest, \{ pendingOnly: true, rows: board\?\.requests \}\)/,
      /loadUnplannedRows\(seatIds, isTest, \{ rows: board\?\.unplanned \}\)/,
      /loadPlanEditRows\(seatIds, isTest, viewer\.cairoToday, \{ rows: board\?\.planEdits \}\)/,
      /loadTeamToday\(seatIds, isTest, viewer\.visitDay, board\)/,
      /loadDayStartsBySeat\(seatIds, isTest, viewer\.visitDay, \{ rows: board\?\.dayStarts \}\)/,
    ]) {
      assert.match(team, handOver, `each section goes to the loader that read it: ${handOver.source}`);
    }
    // A loader handed rows reads nothing; one handed none reads as it always did.
    for (const [path, guard] of [
      ["src/lib/phoenix-crm/server/list.ts", /if \(options\.rows && options\.pendingOnly\) \{\s*return \[\.\.\.options\.rows\]\.sort/],
      ["src/lib/phoenix-crm/server/unplanned.ts", /if \(options\.rows\) return \[\.\.\.options\.rows\]\.sort/],
      ["src/lib/phoenix-crm/server/plan-edits.ts", /if \(options\.rows\) return \[\.\.\.options\.rows\]\.sort/],
      ["src/lib/phoenix-crm/server/day-start.ts", /if \(options\.rows\) \{[\s\S]*?return out;\s*\}/],
    ] as const) {
      assert.match(code(path), guard, `${path} answers from the rows it is handed`);
    }
    assert.match(team, /board\s*\?\s*fromBoard\(board\.plans\)\s*:\s*supabase/, "the week's plans from the call, else the read");
    assert.match(team, /board\s*\?\s*fromBoard\(board\.visits\)\s*:\s*supabase/, "the day's visits from the call, else the read");
    assert.match(team, /: loadUncountedFarVisitHolds\(\{ from: date, to: date \}\);/, "the holds from the call, else the read");
    assert.match(
      code("src/lib/phoenix-crm/server/administrator-reversals.ts"),
      /read && canOverrideDecision\(viewer, isTest\) \? \{ \.\.\.read, untouched: untouchedReopenings\(read\.edits\) \} : await readReversibleRows\(viewer, isTest\)/,
      "the counts take the handed rows only for the Administrator, through the same untouched-week test",
    );
  }
}
