import { ClipboardList } from "lucide-react";
import { redirect } from "next/navigation";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { RepDevelopmentRecordView } from "@/components/coaching/rep-development/rep-development-record";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContextFromPage } from "@/lib/auth/server";
import { canOpenRepDevelopmentTeam } from "@/lib/coaching/rep-development/access";
import {
  getRepDevelopmentModuleLinks,
  getRepDevelopmentRecord,
  RepDevelopmentError,
  type RepDevelopmentRecord,
} from "@/lib/coaching/rep-development/service";
import { parseRepDevelopmentTab, repDevelopmentTitle } from "@/lib/coaching/rep-development/vocabulary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One Medical Rep's three forms in the admin shell. Read only, except the HR / L&D sign-off on a
// shared appraisal, which the Super Admin may give.

type PageProps = {
  params: Promise<{ hrId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const listHref = "/coaching/rep-development";

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

/** The form and the year the viewer asked for, carried onto the portal twin. */
function preservedQuery(query: Record<string, string | string[] | undefined>) {
  const carried = new URLSearchParams();
  const tab = parseRepDevelopmentTab(first(query.tab));
  if (tab !== "coaching") carried.set("tab", tab);
  const year = first(query.year)?.trim();
  if (year) carried.set("year", year);
  const report = first(query.report)?.trim().slice(0, 64);
  if (report && tab === "coaching") carried.set("report", report);
  // The planned day a new report is written for, from the owed list (plan-gate.ts).
  const date = first(query.date)?.trim();
  if (report && tab === "coaching" && date && /^\d{4}-\d{2}-\d{2}$/.test(date)) carried.set("date", date);
  const text = carried.toString();
  return text ? `?${text}` : "";
}

export default async function RepDevelopmentRecordAdminPage({ params, searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  const { hrId: rawHrId } = await params;
  const hrId = decodeURIComponent(rawHrId);
  const query = await searchParams;
  const year = first(query.year);
  const tab = parseRepDevelopmentTab(first(query.tab));
  // The admin layout forwards a portal viewer before this runs (src/lib/navigation/portal-twins.ts);
  // this line is the page's own declaration of that twin.
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect(`/employee-portals/rep-development/${encodeURIComponent(hrId)}${preservedQuery(query)}`);
  }
  if (!canOpenRepDevelopmentTeam(access) || !(await canAccess(access, "rep_development", "read"))) {
    redirect("/admin/access");
  }

  let record: RepDevelopmentRecord;
  try {
    record = await getRepDevelopmentRecord(access, hrId, { year });
  } catch (error) {
    if (isForbiddenError(error) || error instanceof RepDevelopmentError) redirect(listHref);
    throw error;
  }

  const links = await getRepDevelopmentModuleLinks(access, { repHrId: record.rep.hrId });

  return (
    <div className="space-y-6">
      <AdminPageHero
        description={[record.rep.name, record.rep.lineName, record.rep.districtName].filter(Boolean).join(" · ")}
        eyebrow="Coaching"
        icon={<ClipboardList className="h-3.5 w-3.5" />}
        title={repDevelopmentTitle}
      />
      <RepDevelopmentRecordView
        baseHref={`${listHref}/${encodeURIComponent(record.rep.hrId)}`}
        links={links}
        listHref={listHref}
        record={record}
        tab={tab}
        variant="admin"
      />
    </div>
  );
}
