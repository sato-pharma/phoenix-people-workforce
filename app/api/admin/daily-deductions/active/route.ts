import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext, jsonError } from "@/lib/deductions/http.ts";
import { assertDailyDeductionsReadActor } from "@/lib/daily-deductions/permissions.ts";
import { getActiveDailyPublication, getDailyPublicationLines } from "@/lib/daily-deductions/service.ts";
import { loadReleasedLineDisputes } from "@/lib/dispute-center/row-disputes.ts";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The one active (published, not superseded) snapshot and its lines, or null. */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "deductions", "read");
    assertDailyDeductionsReadActor(access);

    const publication = await getActiveDailyPublication();
    if (!publication) {
      return NextResponse.json({ success: true, publication: null, lines: [] });
    }
    const storedLines = await getDailyPublicationLines(publication.id);
    // Which lines the employee disputed (owner, 2026-12-26). A failed read never costs the list; it is
    // SAID (`disputesUnavailable`), because an unmarked line would read as "nobody disputed it".
    const [names, disputes] = await Promise.all([
      namesByHrId([...storedLines.map((line) => line.employeeHrId), publication.publishedBy]),
      loadReleasedLineDisputes(storedLines).catch(() => null),
    ]);
    const lines = storedLines.map((line) => ({
      ...line,
      disputes: disputes?.get(line.id) ?? [],
      employeeName: names.get(line.employeeHrId) ?? line.employeeName,
    }));
    // The releaser by NAME — publishedBy is an HR id (or a login), which never reaches a screen.
    const publishedByName = names.get(publication.publishedBy) ?? null;
    return NextResponse.json({ success: true, publication: { ...publication, publishedByName }, lines, disputesUnavailable: disputes === null });
  } catch (error) {
    return jsonError(error, "Failed to load the active daily deductions tally.");
  }
}
