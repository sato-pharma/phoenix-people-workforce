import { PauseCircle } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { ApprovalTabs } from "@/components/approval-charts/approval-tabs";
import { HoldDecision, HoldReasons } from "@/components/approvals-hub/fake-location-hold-band";
import { listRequestHolds } from "@/lib/approvals/fake-location-holds";
import { resolveAccessContextFromPage } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

/**
 * On Hold (owner, 26 Dec 2026): the marketing requests and direct orders whose customer a rep used a fake location on,
 * each with why, and with Release and Cancel. The administrator's page alone.
 */
export default async function RequestsOnHoldPage() {
  const access = await resolveAccessContextFromPage();
  if (access.role !== "Super Admin") redirect("/admin");
  const held = await listRequestHolds(access);

  return (
    <div className="space-y-5">
      <AdminPageHero
        description="Marketing requests and direct orders held because a rep used a fake location on their customer. Nobody can approve, reject or return one until you release it or cancel it."
        eyebrow="Approvals Hub"
        icon={<PauseCircle className="h-3.5 w-3.5" />}
        title="On Hold"
      />
      <ApprovalTabs chart="on_hold" className="space-y-5" label="On hold">
        {held.length === 0 ? (
          <section className={`${adminPanelClassName} px-4 py-8 text-center text-phx-sm text-slate-600`}>Nothing is on hold.</section>
        ) : (
          held.map((request) => (
            <article className={`${adminPanelClassName} p-4`} key={request.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="break-words text-phx-md font-black text-slate-950">{request.title}</h2>
                <p className="text-phx-md font-black text-slate-950">{request.amount}</p>
              </div>
              <p className="mt-1 text-phx-sm text-slate-700">
                Raised by {request.requester}
                {request.customer ? (
                  <>
                    {" for "}
                    <bdi className="font-bold">{request.customer}</bdi>
                  </>
                ) : null}
                . On hold since {request.since}.
              </p>
              <div className="mt-3 border border-rose-300 bg-rose-50 px-4 py-3">
                <HoldReasons reasons={request.reasons} />
                <HoldDecision holdId={request.id} />
              </div>
              <Link className="mt-3 inline-block text-phx-sm font-bold text-orange-600 hover:text-orange-700" href={request.href}>
                Open the request
              </Link>
            </article>
          ))
        )}
      </ApprovalTabs>
    </div>
  );
}
