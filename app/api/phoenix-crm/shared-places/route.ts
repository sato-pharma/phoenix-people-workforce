import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { phoenixCrmFailure, searchOf } from "@/lib/phoenix-crm/server/http";
import { createSharedPlace, customerIsTheBuilding, loadSharedPlacesFor } from "@/lib/phoenix-crm/server/shared-places";
import { addVenueTimetable, addVenueTimetablePages } from "@/lib/phoenix-crm/server/venue-timetable";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET = the polyclinics, medical centres, towers and hospital outpatient suites already captured in one
// territory, for the picker on the validate and add-a-place screens. A reader of the territory.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const viewer = await resolvePhoenixCrmViewer(access);
    const search = searchOf(request);
    const sharedPlaces = await loadSharedPlacesFor(viewer, { seatId: search.get("seatId"), test: search.get("test") });
    return NextResponse.json({ sharedPlaces, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not load the polyclinics and centres.");
  }
}

// POST = capture one at its door: the live photo of the sign on the building and the two location
// readings, once and for good (owner, 2026-10-09 — "the rep validates it at the door"). The
// territory's own rep or one of its managers, which is what `territoryForValidation` in the service
// means; `create` here is gate one.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "create");
    const viewer = await resolvePhoenixCrmViewer(access);
    const body = (await request.json()) as { action?: unknown } | null;
    // The building's timetable on its own (owner, 2026-10-10): first photograph, or the board replaced.
    if (body?.action === "timetable") {
      const timetable = await addVenueTimetable(viewer, body);
      return NextResponse.json({ success: true, timetable });
    }
    // Photos ADDED to the timetable on file, which stays (owner, 25 Nov 2026: "replace ... or add to what exists").
    if (body?.action === "timetable_pages") {
      const timetablePages = await addVenueTimetablePages(viewer, body);
      return NextResponse.json({ success: true, timetablePages });
    }
    // Is this customer the building itself (a hospital)? Then its sign answers and no timetable is asked (owner,
    // 25 Dec 2026). Writes nothing; a POST so the customer's name is never in a web address.
    if (body?.action === "own_building") {
      const ownBuilding = await customerIsTheBuilding(viewer, body);
      return NextResponse.json({ ownBuilding, success: true });
    }
    const sharedPlace = await createSharedPlace(viewer, body);
    return NextResponse.json({ sharedPlace, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not save this polyclinic or centre.");
  }
}
