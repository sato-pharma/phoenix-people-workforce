import { redirect } from "next/navigation";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimCommentTeam } from "@/components/admin/satoslim/satoslim-comment-lists";
import { SatoslimPharmacistsPanel } from "@/components/admin/satoslim/satoslim-pharmacists-panel";
import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { logError } from "@/lib/observability/log";
import { canAnswerSatoslimComments, canDoSatoslimPharmacistWork } from "@/lib/satoslim-orders/access";
import { metaCommentsToken } from "@/lib/satoslim-orders/comments/meta";
import { commentStanding } from "@/lib/satoslim-orders/comments/rules";
import { loadCommentSettings, loadCommentTeam, type CommentTeamList } from "@/lib/satoslim-orders/comments/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The comments under Satoslim's posts and ads that a person must answer, for A-9 (owner, 23 Dec 2026). Only the
 * team's list, and the pharmacists who wait for his answer (1 Jan 2027): the switch, the message and the price questions are the Super Admin's, at /admin/satoslim/comments. The
 * gate is canAnswerSatoslimComments (src/lib/satoslim-orders/access.ts), asked here on the server and again by the
 * button's own route.
 */
export default async function SatoslimCommentsPortalPage() {
  const access = await resolveAccessContextFromPage();
  if (access.source === "guest" || !canAnswerSatoslimComments(access.role, access.hrId)) redirect("/employee-portals");

  const now = new Date();
  const [team, arriving] = await Promise.all([
    loadCommentTeam(now).catch((error: unknown): CommentTeamList | null => {
      logError("The Satoslim comments could not be listed for the team", { error, labels: { event: "satoslim_comments_portal_list_failed" } });
      return null;
    }),
    loadCommentSettings()
      .then((settings) => commentStanding(settings, metaCommentsToken() !== null, now).working)
      .catch((error: unknown) => {
        logError("The Satoslim comments page could not tell whether Phoenix is reading", { error, labels: { event: "satoslim_comments_portal_switch_failed" } });
        return null;
      }),
  ]);

  return (
    <EmployeePortalPageShell
      badge="Sales"
      title="Satoslim comments"
      description="The pharmacists and the comments under Satoslim's posts and ads that a person must answer."
      errorBoundaryTitle="Satoslim comments unavailable"
    >
      <div className="space-y-6">
        {canDoSatoslimPharmacistWork("questions", access.role, access.hrId) ? <SatoslimPharmacistsPanel work="questions" /> : null}
        {arriving === true ? null : (
          <AdminCallout tone="warning">
            <span>
              {arriving === null
                ? "Phoenix could not check whether new comments are arriving here. Refresh to try again."
                : "Phoenix is not reading the comments now, so no new one arrives here. Until it does, look under the posts and ads themselves."}
            </span>
          </AdminCallout>
        )}
        <SatoslimCommentTeam team={team} />
      </div>
    </EmployeePortalPageShell>
  );
}
