import Link from "next/link";
import { redirect } from "next/navigation";
import { MessageSquareReply, Power, ShoppingBag, Users } from "lucide-react";

import { AdminPageHero, AdminStatCard } from "@/components/admin/admin-design-system";
import { CommentRows, SatoslimCommentTeam } from "@/components/admin/satoslim/satoslim-comment-lists";
import { SatoslimPharmacistsPanel } from "@/components/admin/satoslim/satoslim-pharmacists-panel";
import { SatoslimCommentRepliesPanel } from "@/components/admin/satoslim/satoslim-comment-replies-panel";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { logError } from "@/lib/observability/log";
import { canManageSatoslimWhatsApp } from "@/lib/satoslim-orders/access";
import { metaCommentsToken } from "@/lib/satoslim-orders/comments/meta";
import { commentReadingsReady } from "@/lib/satoslim-orders/comments/readings";
import { commentOutcomeWords, commentStanding, type CommentSettings } from "@/lib/satoslim-orders/comments/rules";
import { COMMENT_LATEST_ROWS, COMMENT_LISTED_DAYS, loadCommentOverview, loadCommentSettings, loadCommentTeam, type CommentOverview, type CommentTeamList } from "@/lib/satoslim-orders/comments/store";

export const dynamic = "force-dynamic";

/**
 * Private replies to Facebook and Instagram comments (owner, 22 Dec 2026). Super Admin only: the same gate as the
 * WhatsApp bot, checked here and again by /api/admin/satoslim/comments; this redirect is not the boundary.
 */
export default async function SatoslimCommentsPage() {
  const access = await resolveAccessContextFromPage();
  if (access.source === "guest" || !canManageSatoslimWhatsApp(access.role)) redirect("/admin");

  const now = new Date();
  // Each part on its own: one that cannot be read says so and never empties the others.
  const read = async <T,>(work: Promise<T>, part: string): Promise<T | null> =>
    work.catch((error: unknown) => {
      logError(`Satoslim comments page could not read ${part}`, { error, labels: { event: "satoslim_comments_page_read_failed" } });
      return null;
    });
  const [settings, overview, team]: [CommentSettings | null, CommentOverview | null, CommentTeamList | null] = await Promise.all([
    read(loadCommentSettings(), "the switch"),
    read(loadCommentOverview(now), "the price questions"),
    read(loadCommentTeam(now), "the team's list"),
  ]);
  const connected = metaCommentsToken() !== null;
  const standing = settings ? commentStanding(settings, connected, now) : null;
  const count = (value: number | undefined) => (value === undefined ? "Not read" : String(value));

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <AdminPageHero
        eyebrow="Satoslim"
        title="Facebook and Instagram comments"
        description="Whoever asks the price under a Satoslim post or ad gets one private message with the offers and a link to order, and whoever asks only about pharmacies gets the pharmacy reply. Health questions and complaints are never answered automatically: the Marketing Manager answers them, from Satoslim Comments in the portal."
        icon={<MessageSquareReply className="h-3.5 w-3.5" />}
        actions={
          <Link className="text-sm font-semibold text-blue-700 underline underline-offset-2" href="/admin/satoslim">
            Satoslim online sales
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <AdminStatCard description={!settings ? "Refresh to try again" : settings.enabled && standing?.working ? "Price questions are answered" : "Nobody is answered now"} icon={<Power className="h-5 w-5" />} label="Switch" size="compact" tone={settings?.enabled && standing?.working ? "emerald" : "rose"} value={!settings ? "Not read" : settings.enabled ? "On" : "Off"} />
        <AdminStatCard description="Last 30 days" icon={<MessageSquareReply className="h-5 w-5" />} label="Answered in private" size="compact" tone="blue" value={count(overview?.sent30)} />
        <AdminStatCard description="Last 30 days, not canceled" icon={<ShoppingBag className="h-5 w-5" />} label="Orders from the replies" size="compact" tone="emerald" value={count(overview?.orders30)} />
        <AdminStatCard description="Not answered yet" icon={<Users className="h-5 w-5" />} label="Waiting for a person" size="compact" tone="orange" value={count(team?.waitingTotal)} />
      </div>

      {settings ? (
        <SatoslimCommentRepliesPanel connected={connected} initialSettings={settings} readAt={now.toISOString()} readsTwice={commentReadingsReady()} />
      ) : (
        <p className="border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">The switch and the message could not be read just now, so they are not shown. Refresh to try again.</p>
      )}

      <SatoslimPharmacistsPanel work="questions" />
      <SatoslimCommentTeam team={team} />

      <SatoslimPanel title="Price and pharmacy questions" description={`What became of each one. Last ${COMMENT_LISTED_DAYS} days, the newest ${COMMENT_LATEST_ROWS}. Thanks, tags and jokes are not kept.`}>
        <CommentRows empty="No price question yet." rows={overview?.rows ?? null}>
          {(row) => <p className="break-words text-slate-700">{commentOutcomeWords(row, now, settings?.enabled === true)}</p>}
        </CommentRows>
      </SatoslimPanel>
    </div>
  );
}
