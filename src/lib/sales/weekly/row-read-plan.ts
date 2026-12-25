/**
 * How the weekly rows are read, and the one order they are handed on in.
 *
 * WHY (25 Dec 2026, "Fix Weekly Sales"): a manager's open read all 86,244 validated rows in two lanes, one of
 * 67 pages and one of 21, each page waiting for the one before it. The rows are the same whatever order the
 * pages arrive in, so the read is split into many short lanes instead, and the rows are put back in the order
 * the long walk gave them. That order is part of the contract: the first row of a code names it, and sums of
 * decimals are only identical to the last digit when they are added in the same order.
 */

/** Rows a lane aims for. An upload holds up to about 2,700 rows and is never split, so a lane is 3 or 4 pages. */
export const WEEKLY_READ_LANE_ROWS = 3_000;

/** The walk these rows were always read in: 100 uploads at a time, and by row id inside each hundred. */
const WALK_UPLOADS = 100;

/**
 * Whole uploads packed into lanes of about WEEKLY_READ_LANE_ROWS, biggest first. `rowsOf` is the upload's own
 * row count and only a hint: every lane still pages until it runs out, so a wrong count costs time, never rows.
 */
export function planWeeklyRowReads(batchIds: readonly string[], rowsOf: (batchId: string) => number | null | undefined): string[][] {
  const sized = batchIds.map((id, at) => {
    const rows = Number(rowsOf(id));
    return { at, id, rows: Number.isFinite(rows) && rows > 0 ? rows : 1_000 };
  });
  sized.sort((left, right) => right.rows - left.rows || left.at - right.at);
  const lanes: { ids: string[]; rows: number }[] = [];
  for (const batch of sized) {
    const lane = lanes.find((candidate) => candidate.ids.length < WALK_UPLOADS && candidate.rows + batch.rows <= WEEKLY_READ_LANE_ROWS);
    if (lane) {
      lane.ids.push(batch.id);
      lane.rows += batch.rows;
    } else {
      lanes.push({ ids: [batch.id], rows: batch.rows });
    }
  }
  return lanes.map((lane) => lane.ids);
}

/** Rows and their ids, side by side, in the order the one-by-one walk over `batchIds` reads them. */
export function inWeeklyWalkOrder<Row extends { batchId: string }>(
  rows: readonly Row[],
  ids: readonly number[],
  batchIds: readonly string[],
): { rows: Row[]; ids: number[] } {
  const hundredOf = new Map(batchIds.map((id, at) => [id, Math.floor(at / WALK_UPLOADS)]));
  const hundreds = rows.map((row) => hundredOf.get(row.batchId) ?? 0);
  const order = rows.map((_, at) => at).sort((left, right) => hundreds[left] - hundreds[right] || ids[left] - ids[right]);
  return { rows: order.map((at) => rows[at]), ids: order.map((at) => ids[at]) };
}
