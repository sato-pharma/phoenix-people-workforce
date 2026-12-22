import Link from "next/link";
import { redirect } from "next/navigation";
import { MessageSquareReply, Power, ShoppingBag, Users } from "lucide-react";

import { AdminPageHero, AdminStatCard } from "@/components/admin/admin-design-system";
import { SatoslimCommentRepliesPanel } from "@/components/admin/satoslim/satoslim-comment-replies-panel";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { logError } from "@/lib/observability/log";
import { canManageSatoslimWhatsApp } from "@/lib/satoslim-orders/access";
import { metaCommentsToken } from "@/lib/satoslim-orders/comments/meta";
import { COMMENT_PLATFORM_LABELS, commentOutcomeWords, commentStanding, type CommentSettings } from "@/lib/satoslim-orders/comments/rules";
import { COMMENT_LATEST_ROWS, COMMENT_TEAM_ROWS, loadCommentOverview, loadCommentSettings, type CommentListing, type CommentOverview } from "@/lib/satoslim-orders/comments/store";

export const dynamic = "force-dynamic";

/** One list of comments, or why there is none to show. */
function CommentList({ empty, now, rows }: { empty: string; now: Date; rows: CommentListing[] | null }) {
  if (rows === null) return <p className="p-4 text-sm text-rose-700 sm:p-5">The comments could not be read just now. Refresh to try again.</p>;
  if (rows.length === 0) return <p className="p-4 text-sm text-slate-600 sm:p-5">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-200">
      {rows.map((row) => (
        <li className="grid grid-cols-1 gap-1 px-4 py-3 text-sm sm:px-5 md:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)] md:gap-4" key={row.id}>
          <div className="text-slate-600">
            <p className="font-semibold text-slate-900">{COMMENT_PLATFORM_LABELS[row.platform]}</p>
            <p>{cairoDateTime12h(row.commentedAt)}</p>
          </div>
          <p className="min-w-0 break-words text-slate-900" dir="auto">
            {row.text}
          </p>
          <div className="min-w-0">
            <p className={`break-words ${row.status === "team" ? "font-semibold text-amber-800" : "text-slate-700"}`}>{commentOutcomeWords(row, now)}</p>
            {row.link ? (
              <a className="font-semibold text-blue-700 underline underline-offset-2" href={row.link} rel="noreferrer" target="_blank">
                {row.platform === "instagram" ? "Open the post" : "Open the comment"}
              </a>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Private replies to Facebook and Instagram comments (owner, 22 Dec 2026). Super Admin only: the same gate as the
 * WhatsApp bot, checked here and again by /api/admin/satoslim/comments; this redirect is not the boundary.
 */
export default async function SatoslimCommentsPage() {
  const access = await resolveAccessContextFromPage();
  if (access.source === "guest" || !canManageSatoslimWhatsApp(access.role)) redirect("/admin");

  let settings: CommentSettings | null = null;
  try {
    settings = await loadCommentSettings();
  } catch (error) {
    logError("Satoslim comments page could not read the switch", { error, labels: { event: "satoslim_comments_page_settings_failed" } });
  }
  let overview: CommentOverview | null = null;
  try {
    overview = await loadCommentOverview();
  } catch (error) {
    logError("Satoslim comments page could not list the comments", { error, labels: { event: "satoslim_comments_page_list_failed" } });
  }
  const now = new Date();
  const connected = metaCommentsToken() !== null;
  const standing = settings ? commentStanding(settings, connected, now) : null;
  const count = (value: number | undefined) => (value === undefined ? "Not read" : String(value));

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <AdminPageHero
        eyebrow="Satoslim"
        title="Facebook and Instagram comments"
        description="Whoever asks the price under a Satoslim post or ad gets one private message with the offers and a link to order. Health questions and complaints are listed here for the team and never answered automatically."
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
        <AdminStatCard description="Last 30 days" icon={<Users className="h-5 w-5" />} label="For the team" size="compact" tone="orange" value={count(overview?.team30)} />
      </div>

      {settings ? (
        <SatoslimCommentRepliesPanel connected={connected} initialSettings={settings} readAt={now.toISOString()} />
      ) : (
        <p className="border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">The switch and the message could not be read just now, so they are not shown. Refresh to try again.</p>
      )}

      <SatoslimPanel title="For the team" description={`Health questions, complaints, shops, and prices asked beside something Phoenix does not understand. Nobody here gets an automatic message: a person opens the comment and answers. Last 30 days, the newest ${COMMENT_TEAM_ROWS}.`}>
        <CommentList empty="Nobody is waiting for the team." now={now} rows={overview?.team ?? null} />
      </SatoslimPanel>

      <SatoslimPanel title="Price questions" description={`What became of each one. Last 30 days, the newest ${COMMENT_LATEST_ROWS}. Thanks, tags and jokes are not kept.`}>
        <CommentList empty="No price question yet." now={now} rows={overview?.rows ?? null} />
      </SatoslimPanel>
    </div>
  );
}
