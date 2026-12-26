/**
 * Territory Management — the brick borders' reader and writer (rule: `brick-border-rules.ts`).
 *
 * `worked_out` is written only by `scripts/brick-borders-build.ts`; `drawn` only here, by the Super Admin. A saved
 * border reaches every place Phoenix matches within five minutes, the brick index's own window
 * (`src/lib/crm/brick-geo.ts`).
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { drawnBorder, readBorder, type BrickBorder } from "@/lib/territory-management/brick-border-rules";
import { loadTerritoryMap } from "@/lib/territory-management/service";

export type BrickBorderEntry = {
  areaCode: string;
  areaName: string;
  /** What is in force: the drawn border, else Phoenix's own, else none. */
  border: BrickBorder | null;
  brickId: string;
  brickName: string;
  drawn: boolean;
  /** Phoenix has a border of its own to go back to when the drawn one is taken away. */
  hasWorkedOut: boolean;
};

export type BrickBordersView = { bricks: BrickBorderEntry[] };

type BorderRow = { brick_id: string; drawn: unknown; worked_out: unknown };

async function readRow(brickId: string): Promise<BorderRow | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("brick_borders")
    .select("brick_id, worked_out, drawn")
    .eq("brick_id", brickId)
    .maybeSingle();
  if (error) throw new Error(`The border could not be read: ${error.message}`);
  return data as BorderRow | null;
}

/** The borders of the bricks on the map, through the map's own scoped read. */
export async function loadBrickBorders(params: {
  access: AccessContext;
  areaCodes: string[];
  lineCode: string;
}): Promise<BrickBordersView> {
  const { bricks } = await loadTerritoryMap(params);
  if (bricks.length === 0) return { bricks: [] };
  const { data, error } = await getSupabaseAdmin()
    .from("brick_borders")
    .select("brick_id, worked_out, drawn")
    .in("brick_id", bricks.map((brick) => brick.brickId));
  // An unread table is said as a failure, never shown as bricks with no border.
  if (error) throw new Error(`The brick borders could not be read: ${error.message}`);
  const rows = new Map(((data ?? []) as BorderRow[]).map((row) => [row.brick_id, row]));
  const entries = bricks.map((brick): BrickBorderEntry => {
    const row = rows.get(brick.brickId);
    const drawn = readBorder(row?.drawn);
    const workedOut = readBorder(row?.worked_out);
    return {
      areaCode: brick.areaCode,
      areaName: brick.areaName,
      border: drawn ?? workedOut,
      brickId: brick.brickId,
      brickName: brick.brickName,
      drawn: drawn !== null,
      hasWorkedOut: workedOut !== null,
    };
  });
  return { bricks: entries.sort((a, b) => a.brickName.localeCompare(b.brickName, "ar")) };
}

/** Store the border a person drew for one brick. Phoenix's own border stays beneath it. */
export async function saveDrawnBorder(params: { brickId: string; drawnByHrId: string | null; pieces: unknown }): Promise<void> {
  const { brickId, drawnByHrId, pieces } = params;
  if (!brickId) throw new Error("Invalid request: brickId is required.");
  if (!drawnByHrId) throw new Error("Invalid request: this login carries no HR ID, so the border would have no name on it.");
  const { data: brick, error: brickError } = await getSupabaseAdmin()
    .from("source_of_sales_bricks")
    .select("brick_id")
    .eq("brick_id", brickId)
    .maybeSingle();
  if (brickError) throw new Error(`The brick could not be read: ${brickError.message}`);
  if (!brick) throw new Error("Not found: brick does not exist.");
  const held = await readRow(brickId);
  const border = drawnBorder(pieces, readBorder(held?.drawn) ?? readBorder(held?.worked_out));
  const { error } = await getSupabaseAdmin()
    .from("brick_borders")
    .upsert(
      { brick_id: brickId, drawn: border, drawn_at: new Date().toISOString(), drawn_by_hr_id: drawnByHrId },
      { onConflict: "brick_id" },
    );
  if (error) throw new Error(`The border could not be saved: ${error.message}`);
}

/** Take the drawn border away: Phoenix's own is in force again, or the brick has none. */
export async function clearDrawnBorder(brickId: string): Promise<void> {
  if (!brickId) throw new Error("Invalid request: brickId is required.");
  const held = await readRow(brickId);
  if (!held || held.drawn === null) throw new Error("Not found: this brick has no drawn border.");
  const table = getSupabaseAdmin().from("brick_borders");
  const { error } =
    held.worked_out === null
      ? await table.delete().eq("brick_id", brickId)
      : await table.update({ drawn: null, drawn_at: null, drawn_by_hr_id: null }).eq("brick_id", brickId);
  if (error) throw new Error(`The border could not be taken away: ${error.message}`);
}
