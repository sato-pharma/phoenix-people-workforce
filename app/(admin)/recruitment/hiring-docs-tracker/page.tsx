import { FolderCheck } from "lucide-react";
import { redirect } from "next/navigation";

import { PageContainer } from "@/components/layout/page-container";
import { HiringDocsTrackerView } from "@/components/offers/hiring-docs-tracker";
import { RecruitmentEmptyState, RecruitmentPageHeader, RecruitmentPanel } from "@/components/recruitment/recruitment-premium";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { logError } from "@/lib/observability/log";
import { loadHiringDocsTracker, type HiringDocsTracker } from "@/lib/offers/hiring-docs-tracker";

export const dynamic = "force-dynamic";

// Hiring Docs Tracker: where everyone who was sent an offer stands with their papers (owner, 17 Dec
// 2026, for Talent Acquisition), starting with the offers sent in December 2026. Gated on `offers: read`, the grant Job Offers opens on and the one its
// two menu rows carry; the loader asserts it again. A plain row, not a hub card, and no portal twin:
// nobody who holds `offers` works in the portal.
export default async function HiringDocsTrackerPage() {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "offers", "read"))) redirect("/employee-portals");

  let tracker: HiringDocsTracker | null = null;
  try {
    tracker = await loadHiringDocsTracker(access);
  } catch (error) {
    logError("The Hiring Docs Tracker could not be read", {
      error: error instanceof Error ? error : new Error(String((error as { message?: string } | null)?.message ?? error)),
      labels: { event: "hiring_docs_tracker_unread" },
    });
  }

  return (
    <PageContainer>
      <div className="space-y-6">
        <RecruitmentPageHeader
          description="Everyone sent a job offer from December 2026 on, where they stand, and the papers they still have to bring."
          icon={<FolderCheck aria-hidden="true" className="h-3.5 w-3.5" />}
          title="Hiring Docs Tracker"
        />
        {tracker ? (
          <HiringDocsTrackerView offersSent={tracker.offersSent} people={tracker.people} todayKey={tracker.todayKey} />
        ) : (
          <RecruitmentPanel icon={<FolderCheck aria-hidden="true" className="h-4 w-4" />} title="Offers and papers">
            <RecruitmentEmptyState
              message="The offers and papers could not be read just now, so nothing is shown rather than a wrong count. Refresh the page in a minute."
              title="Not read"
            />
          </RecruitmentPanel>
        )}
      </div>
    </PageContainer>
  );
}
