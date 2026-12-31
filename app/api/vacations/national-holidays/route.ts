import { NextResponse } from "next/server";

import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { assertPermission } from "@/lib/auth/permissions";
import { employeeHolidayList } from "@/lib/vacation/employee-holiday-list";
import { getConfirmedNationalHolidays } from "@/lib/vacation/national-holidays";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { currentCairoDateParts } from "@/lib/i18n/format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function numberParam(value: string | null) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "leave", "read");

    const url = new URL(request.url);
    // The default month is CAIRO's, never the server's own clock (UTC on production).
    const today = currentCairoDateParts();
    const year = numberParam(url.searchParams.get("year")) || today.year;
    const month = numberParam(url.searchParams.get("month")) || today.month;
    const result = await getConfirmedNationalHolidays({ month, year });
    // This list is read only by the Vacation Request form's National Holidays tab — every employee
    // sees it. The confirming administrator's notes are dropped and a day off confirmed twice is one
    // row (employee-holiday-list.ts); no leave rule reads this response.
    return NextResponse.json({ success: true, ...result, holidays: employeeHolidayList(result.holidays) });
  } catch (error) {
    const message = clientSafeErrorMessage(error, "Unable to load Egyptian national holidays.");
    if (isForbiddenError(error) || message.toLowerCase().includes("forbidden")) {
      return NextResponse.json({ error: "forbidden", message, success: false }, { status: 403 });
    }
    return NextResponse.json({ error: "national_holidays_failed", message, success: false }, { status: 400 });
  }
}
