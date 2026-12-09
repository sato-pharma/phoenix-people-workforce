import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { RepDevelopmentRecordView } from "@/components/coaching/rep-development/rep-development-record";
import { EmployeePortalEmptyState, EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { phxButtonGhostClassName } from "@/components/ui/form-kit";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContextFromPage } from "@/lib/auth/server";
import { canOpenRepDevelopment } from "@/lib/coaching/rep-development/access";
import { repDevelopmentUnavailableMessage } from "@/lib/coaching/rep-development/rollout";
import { getRepDevelopmentRecord, RepDevelopmentError, type RepDevelopmentRecord } from "@/lib/coaching/rep-development/service";
import { parseRepDevelopmentTab, repDevelopmentTitle } from "@/lib/coaching/rep-development/vocabulary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One Medical Rep's three forms. His District Manager fills them, his chain and the company readers
// read them, and he opens his own: his self-assessment, the reports shared with him and his appraisal
// once it is shared. Who may read and fill what is decided in the service, not here.

type PageProps = {
  params: Promise<{ hrId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const listHref = "/employee-portals/rep-development";

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function RepDevelopmentRecordPortalPage({ params, searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  const { hrId } = await params;
  const repHrId = decodeURIComponent(hrId);
  const query = await searchParams;
  const year = first(query.year);
  const tab = parseRepDevelopmentTab(first(query.tab));
  if (resolveNavigationMode(access) !== "employee-portal") {
    const carried = new URLSearchParams();
    if (tab !== "coaching") carried.set("tab", tab);
    if (year) carried.set("year", year);
    const text = carried.toString();
    redirect(`/coaching/rep-development/${encodeURIComponent(repHrId)}${text ? `?${text}` : ""}`);
  }

  if (!canOpenRepDevelopment(access) || !(await canAccess(access, "rep_development", "read"))) {
    return (
      <EmployeePortalEmptyState
        message={repDevelopmentUnavailableMessage}
        title="Rep Development unavailable"
      />
    );
  }

  let record: RepDevelopmentRecord;
  try {
    record = await getRepDevelopmentRecord(access, repHrId, { year });
  } catch (error) {
    if (isForbiddenError(error)) {
      return (
        <EmployeePortalEmptyState message="You cannot open this Medical Representative's forms." title="Rep Development unavailable" />
      );
    }
    if (error instanceof RepDevelopmentError) {
      return <EmployeePortalEmptyState message={error.message} title="Rep Development unavailable" />;
    }
    throw error;
  }

  return (
    <EmployeePortalPageShell
      badge="Field Coaching"
      description={[record.rep.name, record.rep.lineName, record.rep.districtName].filter(Boolean).join(" · ")}
      errorBoundaryTitle="Rep Development is unavailable"
      title={repDevelopmentTitle}
    >
      <div className="space-y-4">
        {record.viewer.isRep ? null : (
          <Link className={phxButtonGhostClassName} href={listHref}>
            <ChevronLeft className="h-4 w-4" />
            All Medical Representatives
          </Link>
        )}
        <RepDevelopmentRecordView
          baseHref={`${listHref}/${encodeURIComponent(record.rep.hrId)}`}
          record={record}
          tab={tab}
          variant="portal"
        />
      </div>
    </EmployeePortalPageShell>
  );
}
