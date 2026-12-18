import { NextResponse } from "next/server";

import { assertPermission, canReadEmployeeDirectory } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { deskCalendarTodayIso } from "@/lib/desk-calendar/month-grid";
import { getEmployeeDirectory } from "@/lib/employees/employee-directory";
import { toQuickCard } from "@/lib/employees/quick-card";
import { quickCardPeopleForAccess } from "@/lib/employees/quick-card-access";
import { buildContactVCard, vCardFileName } from "@/lib/employees/vcard";
import { hrIdsMatch } from "@/lib/hr-id";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Save contact" on the admin topbar's quick card: `?hrId=` → a .vcf for that colleague (owner, 15 Dec
 * 2026). The same read check and the same people (`quickCardPeopleForAccess`) as the quick card itself, so a seat can save
 * exactly the people its quick card shows it, and the file is built from the quick card
 * (src/lib/employees/vcard.ts), so it carries nothing more than the card does.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    if (!(await canReadEmployeeDirectory(access))) {
      await assertPermission(access, "employees", "read");
    }

    const hrId = (new URL(request.url).searchParams.get("hrId") ?? "").trim().slice(0, 40);
    if (!hrId) return NextResponse.json({ error: "missing_hr_id", success: false }, { status: 400 });

    const { rows } = await quickCardPeopleForAccess(await getEmployeeDirectory(), access);
    const row = rows.find((employee) => hrIdsMatch(employee.hrId, hrId));
    if (!row) return NextResponse.json({ error: "not_found", success: false }, { status: 404 });

    const card = toQuickCard(row, deskCalendarTodayIso());
    const fileName = vCardFileName(card.displayName);
    return new NextResponse(buildContactVCard(card), {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": `attachment; filename="contact.vcf"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "Content-Type": "text/vcard; charset=utf-8",
      },
    });
  } catch (error) {
    if (isForbiddenError(error)) {
      return NextResponse.json({ error: "forbidden", message: "You cannot look people up.", success: false }, { status: 403 });
    }
    const message = clientSafeErrorMessage(error, "The contact card could not be made.");
    return NextResponse.json({ error: "vcard_failed", message, success: false }, { status: 500 });
  }
}
