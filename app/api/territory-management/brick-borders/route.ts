import { NextResponse } from "next/server";

import { jsonError } from "@/app/api/territory-management/_lib/route-utils";
import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { clearDrawnBorder, loadBrickBorders, saveDrawnBorder } from "@/lib/territory-management/brick-borders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The borders of the bricks on the map. Super Admin alone, like the drawing they are shown for. */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "territory", "read");
    if (access.role !== "Super Admin") throw new Error("Forbidden: the brick borders are the Super Admin's.");

    const params = new URL(request.url).searchParams;
    const lineCode = params.get("lineCode") ?? "";
    const areaCodes = (params.get("areaCodes") ?? "")
      .split(",")
      .map((code) => code.trim())
      .filter(Boolean);
    if (!lineCode) throw new Error("Invalid request: lineCode is required.");
    if (areaCodes.length === 0) throw new Error("Invalid request: at least one area is required.");

    return NextResponse.json(await loadBrickBorders({ access, areaCodes, lineCode }));
  } catch (error) {
    return jsonError(error, "The brick borders could not be loaded.");
  }
}

/**
 * Draw one brick's border by hand, or take the drawing away. The same bar as moving a brick's pin: a drawn border
 * decides which brick a photo, a visit or a validated place falls in.
 */
export async function POST(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "sales", "import");
    if (access.role !== "Super Admin") throw new Error("Forbidden: only a Super Admin can draw a brick's border.");

    const body = (await request.json()) as { brickId?: unknown; clear?: unknown; pieces?: unknown };
    const brickId = typeof body.brickId === "string" ? body.brickId : "";
    if (body.clear === true) await clearDrawnBorder(brickId);
    else await saveDrawnBorder({ brickId, drawnByHrId: access.hrId ?? null, pieces: body.pieces });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error, "The border could not be saved.");
  }
}
