import type { ReactNode } from "react";

import { SatoslimCommentAnswered } from "@/components/admin/satoslim/satoslim-comment-answered";
import { SatoslimCommentReadyAnswers } from "@/components/admin/satoslim/satoslim-comment-ready-answers";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { COMMENT_PLATFORM_LABELS, commentTeamWords } from "@/lib/satoslim-orders/comments/rules";
import { COMMENT_ANSWERED_ROWS, COMMENT_LISTED_DAYS, COMMENT_TEAM_DAYS, COMMENT_TEAM_ROWS, type CommentListing, type CommentTeamList } from "@/lib/satoslim-orders/comments/store";

/**
 * The lists of Satoslim's comments, for /admin/satoslim/comments (Super Admin) and /employee-portals/satoslim/comments
 * (Hossam Reda, the team's list alone). The CALLER checks the seat first; nothing here is a boundary.
 */

/** One list of comments, or why there is none to show. `null` = it could not be read, which is never drawn as empty. */
export function CommentRows<Row extends CommentListing>({ action, children, empty, rows }: { /** Under the link: open it first, then press. */ action?: (row: Row) => ReactNode; /** What stands beside the words. */ children: (row: Row) => ReactNode; empty: string; rows: readonly Row[] | null }) {
  if (rows === null) return <p className="p-4 text-sm text-rose-700 sm:p-5">The comments could not be read just now. Refresh to try again.</p>;
  if (rows.length === 0) return <p className="p-4 text-sm text-slate-600 sm:p-5">{empty}</p>;
  return (
    // The list's own width decides, not the screen's: beside the portal's menu it is narrower than on the admin page.
    <div className="@container">
      <ul className="divide-y divide-slate-200">
        {rows.map((row) => (
          <li className="grid grid-cols-1 gap-1 px-4 py-3 text-sm sm:px-5 @2xl:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)] @2xl:gap-4" key={row.id}>
            <div className="text-slate-600">
              <p className="font-semibold text-slate-900">{COMMENT_PLATFORM_LABELS[row.platform]}</p>
              <p>{cairoDateTime12h(row.commentedAt)}</p>
            </div>
            <p className="min-w-0 break-words text-slate-900" dir={row.text ? "auto" : undefined}>
              {row.text || "The words are no longer kept."}
            </p>
            <div className="min-w-0">
              {children(row)}
              {row.link ? (
                <a className="font-semibold text-blue-700 underline underline-offset-2" href={row.link} rel="noreferrer" target="_blank">
                  {row.platform === "instagram" ? "Open the post" : "Open the comment"}
                </a>
              ) : null}
              {action?.(row)}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const inWords = (reason: string | null): string => {
  const words = commentTeamWords(reason);
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

/** What waits for a person, the ready answers, and what a person answered. */
export function SatoslimCommentTeam({ team }: { team: CommentTeamList | null }) {
  const more = team && team.waitingTotal > team.waiting.length ? ` ${team.waitingTotal} are waiting; the newest ${COMMENT_TEAM_ROWS} are shown.` : "";
  return (
    <>
      <SatoslimPanel
        title="Waiting for a person"
        description={`Health questions, complaints, shops, and anything else Phoenix does not understand. Phoenix never answers these. Open each one, answer it on Facebook or Instagram, then press Answered. A comment stays here for ${COMMENT_TEAM_DAYS} days.${more}`}
      >
        <CommentRows action={(row) => <SatoslimCommentAnswered answered={false} commentId={row.id} />} empty="Nobody is waiting." rows={team?.waiting ?? null}>
          {(row) => <p className="break-words font-semibold text-amber-800">{inWords(row.reason)}</p>}
        </CommentRows>
      </SatoslimPanel>
      <SatoslimCommentReadyAnswers />
      {team && team.answered.length === 0 ? null : (
        <SatoslimPanel title="Answered" description={`Answered by a person in the last ${COMMENT_LISTED_DAYS} days, the newest ${COMMENT_ANSWERED_ROWS}.`}>
          <CommentRows action={(row) => <SatoslimCommentAnswered answered commentId={row.id} />} empty="None yet." rows={team?.answered ?? null}>
            {(row) => (
              <>
                <p className="break-words text-slate-700">{inWords(row.reason)}</p>
                <p className="break-words font-semibold text-emerald-800">
                  {row.answeredBy ? `Answered by ${row.answeredBy}` : "Answered"}, {cairoDateTime12h(row.answeredAt)}
                </p>
              </>
            )}
          </CommentRows>
        </SatoslimPanel>
      )}
    </>
  );
}
