import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { isMedicalRepExpenseViewer } from "@/lib/outstation/medical-rep-expense-viewer";
import { quoteMedicalRepNoTicketFare } from "@/lib/outstation/service";
import { NoTicketFareUnavailableError } from "@/lib/outstation/train-fare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The fixed train fare of a rep's "No ticket" trip, shown on his form before he submits. A read: it
 * stores nothing, and the submit prices the trip again itself, so a figure sent back is never trusted.
 *
 * Gated like the destination search beside it (places-autocomplete): the permission to file the claim
 * AND the Medical Rep check, both before the billable Google lookup. The home is always the caller's own.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "outstation", "create");
    if (!isMedicalRepExpenseViewer(access)) {
      return NextResponse.json(
        { error: "forbidden", message: "Only Medical Rep users can price a simple expense." },
        { status: 403 },
      );
    }

    const placeId = new URL(request.url).searchParams.get("placeId");
    return NextResponse.json({ fare: await quoteMedicalRepNoTicketFare(access, placeId) });
  } catch (error) {
    if (error instanceof NoTicketFareUnavailableError) {
      return NextResponse.json({ error: "no_ticket_fare_unavailable", message: error.message }, { status: 400 });
    }
    const message = clientSafeErrorMessage(error, "The train fare could not be worked out.");
    return NextResponse.json(
      { error: isForbiddenError(error) ? "forbidden" : "no_ticket_fare_failed", message },
      { status: isForbiddenError(error) ? 403 : 500 },
    );
  }
}
