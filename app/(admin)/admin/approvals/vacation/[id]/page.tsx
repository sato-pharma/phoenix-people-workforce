import { redirect } from "next/navigation";

import { AegisDaysNotice } from "@/components/approvals-hub/aegis-days-notice";
import { VacationRequestDetail } from "@/components/approvals-hub/vacation-request-detail";
import {
  getAegisDaysNoteForApprovalDetail,
  getEarlierWaitingMessageForApprovalDetail,
  getVacationApprovalDetail,
  getWhoElseIsOffForApprovalDetail,
} from "@/lib/approvals-hub/service";
import { resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export default async function AdminVacationApprovalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await resolveAccessContextFromPage();
  const { id } = await params;
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect(`/employee-portals/approvals/vacation/${encodeURIComponent(id)}`);
  }
  const detail = await getVacationApprovalDetail(access, id);
  const [whoElseIsOff, earlierWaitingMessage] = await Promise.all([
    getWhoElseIsOffForApprovalDetail(access, detail),
    getEarlierWaitingMessageForApprovalDetail(access, detail),
  ]);
  return (
    <div className="space-y-5">
      <h1 className="sr-only">Leave request</h1>
      <VacationRequestDetail
        detail={detail}
        backHref="/admin/approvals/vacation"
        whoElseIsOff={whoElseIsOff}
        earlierWaitingMessage={earlierWaitingMessage}
        aegisDaysNotice={<AegisDaysNotice note={getAegisDaysNoteForApprovalDetail(access, detail)} />}
      />
    </div>
  );
}
