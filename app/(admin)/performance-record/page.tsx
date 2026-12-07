import { redirect } from "next/navigation";

import { PerformanceRecordView } from "@/components/performance-record/performance-record-view";
import { resolveLandingPathForRole } from "@/lib/auth/landing";
import { assertPermission, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { todayInCairo } from "@/lib/date-only";
import { listPerformanceRecordSubjects } from "@/lib/performance-record/subjects";

export const dynamic = "force-dynamic";

/**
 * Performance Record — pick a district or national sales manager and a period, and download the
 * record as a PDF (owner, 6 December 2026).
 *
 * SUPER ADMIN ONLY. The gate below redirects rather than rendering a locked shell, and it is NOT the
 * security boundary: `/api/admin/performance-record/pdf` asserts the permission itself, because a
 * hidden page is UX and a route is the boundary.
 *
 * The list of managers is read here, on the server, so the name box can be typed into on the first
 * paint — and so the list never crosses the wire to anybody the gate has already turned away.
 */
export default async function PerformanceRecordPage() {
  const access = await resolveAccessContextFromPage();
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect(resolveLandingPathForRole(access.role));
  }
  try {
    await assertPermission(access, "performance_record", "read");
  } catch {
    redirect(resolveLandingPathForRole(access.role));
  }

  const subjects = await listPerformanceRecordSubjects();
  return <PerformanceRecordView subjects={subjects} todayIso={todayInCairo()} />;
}
