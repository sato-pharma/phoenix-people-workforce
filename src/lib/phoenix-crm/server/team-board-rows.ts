/**
 * Phoenix CRM — the Team tab's first wave in ONE database call (owner, 19 Dec 2026: "Fold the reads").
 *
 * The Team tab used to open with 19 separate reads for the Super Admin — each of seven reads asked once
 * per 40 or 100 territories — and every one of them waited for one of the database server's ~12 connections
 * while the rest of the tab's ~68 requests queued beside it. `phoenix_crm_team_board_rows` (migration
 * 20261219045039) answers the same rows in one call: the same filters, the same columns and the same nested
 * shapes as each read it replaces, so every loader works its section out exactly as before.
 *
 * 🔴 THE ROWS COME BACK IN THE ORDER THE SEPARATE READS PRODUCED. Each old read walked its territories in
 * chunks, in the order of the seat list, and keyset-ordered each chunk by its key; the counts and the stable
 * sorts after it were built on that order. `inChunkOrder` puts the rows back the same way, so nothing
 * downstream can tell which door they came through.
 *
 * Any failure falls back to the separate reads (and is logged), so a missing function or a bad moment costs
 * one round, never the tab.
 */

import { ADMINISTRATOR_REVERSAL_DAYS } from "@/lib/phoenix-crm/administrator-reversal-rules";
import { addDaysIso } from "@/lib/crm/dates";
import { logError } from "@/lib/observability/log";
import { fieldWeekStart } from "@/lib/phoenix-crm/calendar";
import { PLAN_EDIT_WAITING_STATUSES } from "@/lib/phoenix-crm/plan-edit-rules";
import { canOverrideDecision, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { PLAN_STATUSES_WITH_SENT_DAYS } from "@/lib/phoenix-crm/server/plan-day-status";
import { UNPLANNED_WAITING_STATUSES } from "@/lib/phoenix-crm/server/unplanned";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

export type TeamBoardRows = {
  /** Waiting list requests — `loadRequestRows(…, { pendingOnly: true })`'s rows. */
  requests: Row[];
  /** Waiting off-plan visits — `loadUnplannedRows`'s rows. */
  unplanned: Row[];
  /** Waiting asks to edit a live week — `loadPlanEditRows`'s rows. */
  planEdits: Row[];
  /** The visit day's starts — `loadDayStartsBySeat`'s rows. */
  dayStarts: Row[];
  /** The week's plans that can hold a sent day, and the visit day's visits — `loadTeamToday`'s two reads. */
  plans: Row[];
  visits: Row[];
  /** The visit day's far-visit holds that are not approved, every territory — `loadUncountedFarVisitHolds`. */
  farHolds: Row[];
  /** The Administrator's reversible decisions, in the columns their counts read; null for anyone else. */
  reversible: { requests: Row[]; visits: Row[]; edits: Row[] } | null;
};

/** The chunk sizes each separate read walked its territories in, so the rows come back in that order. */
export const TEAM_BOARD_CHUNKS = { requests: 100, unplanned: 200, planEdits: 200, reversible: 100 } as const;

function rowsOf(value: unknown): Row[] {
  return Array.isArray(value) ? (value.filter((row) => row && typeof row === "object") as Row[]) : [];
}

/**
 * The rows in the order a chunked keyset read produced them: by the chunk their territory fell in (the
 * seat list cut into `size`-long slices), then by `key` within the chunk. A row on a territory outside the
 * list sorts last — the function is asked for the list only, so there is none.
 */
export function inChunkOrder(rows: ReadonlyArray<Row>, seatIds: ReadonlyArray<string>, size: number, key: string): Row[] {
  const chunkOf = new Map<string, number>();
  [...new Set(seatIds)].forEach((seatId, index) => {
    if (!chunkOf.has(seatId)) chunkOf.set(seatId, Math.floor(index / size));
  });
  const chunkFor = (row: Row) => chunkOf.get(String(row.seat_id)) ?? Number.MAX_SAFE_INTEGER;
  // A uuid's text and its bytes sort alike, so a plain code-unit comparison is the order Postgres gave each chunk.
  const keyOf = (row: Row) => String(row[key]);
  return [...rows].sort((left, right) => chunkFor(left) - chunkFor(right) || (keyOf(left) < keyOf(right) ? -1 : keyOf(left) > keyOf(right) ? 1 : 0));
}

export type TeamBoardAsk = {
  viewer: PhoenixCrmViewer;
  isTest: boolean;
  seatIds: ReadonlyArray<string>;
};

/** The function's arguments — kept apart so the test can pin them against the separate reads' filters. */
export function teamBoardArgs({ viewer, isTest, seatIds }: TeamBoardAsk, now: number = Date.now()): Record<string, unknown> {
  const reversible = canOverrideDecision(viewer, isTest);
  return {
    p_seat_ids: [...seatIds],
    p_is_test: isTest,
    p_visit_day: viewer.visitDay,
    p_week_start: fieldWeekStart(viewer.visitDay),
    p_plan_statuses: [...PLAN_STATUSES_WITH_SENT_DAYS],
    p_unplanned_statuses: [...UNPLANNED_WAITING_STATUSES],
    p_plan_edit_statuses: [...PLAN_EDIT_WAITING_STATUSES],
    // The earliest Saturday whose week still has a day from today on — plan-edits.ts and the reversals alike.
    p_last_live_week: addDaysIso(viewer.cairoToday, -5),
    // The reversals walk the viewer's whole scope, de-duplicated, exactly as readReversibleRows does.
    p_reversible_seat_ids: reversible ? [...new Set(viewer.scopeTerritories.map((entry) => entry.seatId))] : null,
    p_reversible_since: new Date(now - ADMINISTRATOR_REVERSAL_DAYS * 86400000).toISOString(),
  };
}

/** The answer, each section in the order its separate read produced. */
export function teamBoardRowsOf(data: unknown, ask: TeamBoardAsk, args: Record<string, unknown>): TeamBoardRows {
  const answer = (data && typeof data === "object" ? data : {}) as Row;
  const reversible = answer.reversible && typeof answer.reversible === "object" ? (answer.reversible as Row) : null;
  const reversibleSeats = (args.p_reversible_seat_ids as string[] | null) ?? [];
  return {
    requests: inChunkOrder(rowsOf(answer.requests), ask.seatIds, TEAM_BOARD_CHUNKS.requests, "id"),
    unplanned: inChunkOrder(rowsOf(answer.unplanned), ask.seatIds, TEAM_BOARD_CHUNKS.unplanned, "visit_id"),
    planEdits: inChunkOrder(rowsOf(answer.plan_edits), ask.seatIds, TEAM_BOARD_CHUNKS.planEdits, "id"),
    dayStarts: rowsOf(answer.day_starts),
    plans: inChunkOrder(rowsOf(answer.plans), ask.seatIds, Number.MAX_SAFE_INTEGER, "id"),
    visits: inChunkOrder(rowsOf(answer.visits), ask.seatIds, Number.MAX_SAFE_INTEGER, "id"),
    farHolds: rowsOf(answer.far_holds),
    reversible:
      args.p_reversible_seat_ids && reversible
        ? {
            requests: inChunkOrder(rowsOf(reversible.requests), reversibleSeats, TEAM_BOARD_CHUNKS.reversible, "id"),
            visits: inChunkOrder(rowsOf(reversible.visits), reversibleSeats, TEAM_BOARD_CHUNKS.reversible, "visit_id"),
            edits: inChunkOrder(rowsOf(reversible.edits), reversibleSeats, TEAM_BOARD_CHUNKS.reversible, "id"),
          }
        : null,
  };
}

/** The first wave in one call, or null — and the caller reads each section separately, as it always did. */
export async function readTeamBoardRows(ask: TeamBoardAsk): Promise<TeamBoardRows | null> {
  if (ask.seatIds.length === 0) return null;
  const args = teamBoardArgs(ask);
  try {
    const { data, error } = await getSupabaseAdmin().rpc("phoenix_crm_team_board_rows", args);
    if (error) throw error;
    return teamBoardRowsOf(data, ask, args);
  } catch (error) {
    logError("Phoenix CRM could not read the Team tab's rows in one call; reading them separately", {
      error,
      labels: { event: "phoenix_crm_team_board_rows_failed" },
    });
    return null;
  }
}
