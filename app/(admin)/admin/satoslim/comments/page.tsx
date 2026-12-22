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
import { COMMENT_PLATFORM_LABELS, type CommentSettings } from "@/lib/satoslim-orders/comments/rules";
import { loadCommentOverview, loadCommentSettings, type CommentListing, type CommentOverview } from "@/lib/satoslim-orders/comments/store";

export const dynamic = "force-dynamic";

function outcome(row: CommentListing): string {
  if (row.status === "sent") return "Answered in private";
  if (row.status === "team") return row.reason === "health" ? "For the team: a health question" : "For the team: a complaint or an existing order";
  if (row.status === "claimed" || row.status === "unsure") return `Meta did not confirm the message, so it is not sent again.${row.reason ? ` ${row.reason}` : ""}`;
  return row.status === "failed" ? `Not answered. ${row.reason ?? ""}`.trim() : (row.reason ?? "Not answered.");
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
        <AdminStatCard description={!settings ? "Refresh to try again" : settings.enabled ? "Price questions are answered" : "Nobody is messaged"} icon={<Power className="h-5 w-5" />} label="Switch" size="compact" tone={settings?.enabled ? "emerald" : "rose"} value={!settings ? "Not read" : settings.enabled ? "On" : "Off"} />
        <AdminStatCard description="Last 30 days" icon={<MessageSquareReply className="h-5 w-5" />} label="Answered in private" size="compact" tone="blue" value={count(overview?.sent30)} />
        <AdminStatCard description="Last 30 days, not canceled" icon={<ShoppingBag className="h-5 w-5" />} label="Orders from the replies" size="compact" tone="emerald" value={count(overview?.orders30)} />
        <AdminStatCard description="Last 30 days" icon={<Users className="h-5 w-5" />} label="For the team" size="compact" tone="orange" value={count(overview?.team30)} />
      </div>

      {settings ? (
        <SatoslimCommentRepliesPanel connected={metaCommentsToken() !== null} initialSettings={settings} />
      ) : (
        <p className="border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">The switch and the message could not be read just now, so they are not shown. Refresh to try again.</p>
      )}

      <SatoslimPanel title="The latest comments" description="The last 100 comments Phoenix answered or passed to the team. Thanks, tags and jokes are not kept.">
        {overview === null ? (
          <p className="p-4 text-sm text-rose-700 sm:p-5">The comments could not be read just now. Refresh to try again.</p>
        ) : overview.rows.length === 0 ? (
          <p className="p-4 text-sm text-slate-600 sm:p-5">No comment yet.</p>
        ) : (
          <ul className="divide-y divide-slate-200">
            {overview.rows.map((row) => (
              <li className="grid grid-cols-1 gap-1 px-4 py-3 text-sm sm:px-5 md:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)] md:gap-4" key={row.id}>
                <div className="text-slate-600">
                  <p className="font-semibold text-slate-900">{COMMENT_PLATFORM_LABELS[row.platform]}</p>
                  <p>{cairoDateTime12h(row.commentedAt)}</p>
                </div>
                <p className="break-words text-slate-900" dir="auto">
                  {row.text}
                </p>
                <div className="min-w-0">
                  <p className={`break-words ${row.status === "team" ? "font-semibold text-amber-800" : "text-slate-700"}`}>{outcome(row)}</p>
                  {row.link ? (
                    <a className="font-semibold text-blue-700 underline underline-offset-2" href={row.link} rel="noreferrer" target="_blank">
                      {row.platform === "instagram" ? "Open the post" : "Open the comment"}
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SatoslimPanel>
    </div>
  );
}
