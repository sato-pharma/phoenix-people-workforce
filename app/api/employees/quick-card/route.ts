import { NextResponse } from "next/server";

import { assertPermission, canReadEmployeeDirectory } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { deskCalendarTodayIso } from "@/lib/desk-calendar/month-grid";
import { getEmployeeDirectory } from "@/lib/employees/employee-directory";
import { findEmployeeQuickCards, QUICK_CARD_LIMIT, QUICK_CARD_MAX_QUERY, QUICK_CARD_MIN_QUERY } from "@/lib/employees/quick-card";
import { quickCardPeopleForAccess } from "@/lib/employees/quick-card-access";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The admin topbar's employee quick card: `?q=` part of a name or an HR ID, at most eight cards
 * back. The same read check as `GET /api/employees`; who a seat finds is `quickCardPeopleForAccess`
 * (the people its directory shows it, plus the Talent Acquisition seat's company-wide lookup), and each
 * card is built by `toQuickCard`
 * (src/lib/employees/quick-card.ts), which copies no pay, bank or national ID — only the work email and the mobile he asked for.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    if (!(await canReadEmployeeDirectory(access))) {
      await assertPermission(access, "employees", "read");
    }

    const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, QUICK_CARD_MAX_QUERY);
    if (query.trim().length < QUICK_CARD_MIN_QUERY) {
      return NextResponse.json({ results: [], success: true }, { headers: { "Cache-Control": "no-store" } });
    }

    const { opensProfile, rows } = await quickCardPeopleForAccess(await getEmployeeDirectory(), access);
    return NextResponse.json(
      { results: findEmployeeQuickCards(rows, query, deskCalendarTodayIso(), QUICK_CARD_LIMIT, opensProfile), success: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (isForbiddenError(error)) {
      return NextResponse.json({ error: "forbidden", message: "You cannot look people up.", success: false }, { status: 403 });
    }
    const message = clientSafeErrorMessage(error, "The employee list could not be read.");
    return NextResponse.json({ error: "quick_card_failed", message, success: false }, { status: 500 });
  }
}
