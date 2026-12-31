"use client";

import { useCallback, useRef, useState } from "react";
import { MessageSquareText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ReportItForm } from "@/components/report-it/report-it-form";
import {
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFormErrorClassName,
  phxFormPanelClassName,
} from "@/components/ui/form-tokens";
import { cairoDate } from "@/lib/format/cairo-datetime";
import { replyMessage } from "@/lib/http/reply-words";
import {
  COMMENT_FIND_ACTION_LABELS,
  COMMENT_FIND_MOVES,
  COMMENT_FIND_OPEN,
  commentAsReportText,
  type CommentFindItem,
  type CommentFindStatus,
  type CommentFindsView,
} from "@/lib/report-it/comment-find-status";

/** The rep's own words. Arabic and English share a comment, so each part takes its own direction. */
export function CommentQuote({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((part, index) => (
        <span className="mb-1 block leading-relaxed last:mb-0" dir="auto" key={index}>
          {part}
        </span>
      ))}
    </>
  );
}

export function CommentWhere({ item }: { item: CommentFindItem }) {
  const place = [item.lineName, item.areaName].filter(Boolean).join(" · ");
  return (
    <>
      <span className="block text-xs font-bold text-slate-900">
        <bdi>{item.customerName ?? "Name not recorded"}</bdi>
      </span>
      <span className="block text-xs text-slate-500">{cairoDate(item.visitDate)}</span>
      {place ? <span className="block text-xs text-slate-500">{place}</span> : null}
    </>
  );
}

function Following({ item }: { item: CommentFindItem }) {
  if (item.status !== "following_up") return null;
  return (
    <span className="mb-2 block text-xs font-bold text-orange-700">
      Being followed up{item.followedUpBy ? ` by ${item.followedUpBy}` : ""}
    </span>
  );
}

/**
 * Side effects written in visit comments, for a person on the Report It desk to decide on. The sentences are found
 * by plain rules (`src/lib/report-it/comment-side-effects.ts`), so some will not be side effects: that is what the
 * second button is for. A comment being followed up can become a report here, with its words already in the form.
 * Desktop reads a table, a phone reads cards; nothing scrolls sideways.
 */
export function ReportItCommentFinds({ initial, ownPage = false }: { initial: CommentFindsView | null; /** On Visit Side Effects, where the reports are a page away and the decided ones are listed below. */ ownPage?: boolean }) {
  const router = useRouter();
  const section = useRef<HTMLElement>(null);
  // The form takes the list's place, so a button pressed far down the list would leave the reader in the middle of it.
  const toTop = useCallback(() => requestAnimationFrame(() => section.current?.scrollIntoView({ block: "start" })), []);
  const [open, setOpen] = useState<CommentFindItem[]>(initial?.open ?? []);
  // Kept from the first read: filing a report reads the page again, and this list keeps its own rows.
  const [notListed] = useState(initial ? initial.openTotal - initial.open.length : 0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filing, setFiling] = useState<CommentFindItem | null>(null);
  const [filed, setFiled] = useState<{ commentDone: boolean; reportNumber: string } | null>(null);

  const handleFiled = useCallback(
    (report: { commentDone: boolean; reportNumber: string }) => {
      if (report.commentDone) setOpen((current) => current.filter((entry) => entry.id !== filing?.id));
      setFiled(report);
      setFiling(null);
      // The report belongs to the lists above and below, which the server draws.
      router.refresh();
      toTop();
    },
    [filing?.id, router, toTop],
  );

  async function decide(item: CommentFindItem, to: CommentFindStatus) {
    setBusyId(item.id);
    setError(null);
    setFiled(null);
    try {
      const response = await fetch(`/api/report-it/comment-finds/${encodeURIComponent(item.id)}/status`, {
        body: JSON.stringify({ from: item.status, to }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(replyMessage(payload, "The decision was not saved."));
        return;
      }
      setOpen((current) =>
        COMMENT_FIND_OPEN.includes(to)
          ? current.map((entry) => (entry.id === item.id ? { ...entry, status: to } : entry))
          : current.filter((entry) => entry.id !== item.id),
      );
      // The tiles above and the decided list below are drawn by the server.
      if (ownPage) router.refresh();
    } catch {
      setError("The decision was not saved. Check the connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  function buttons(item: CommentFindItem) {
    return (
      <span className="flex flex-wrap gap-2">
        {item.status === "following_up" ? (
          <button
            className={phxButtonPrimaryClassName}
            disabled={busyId !== null}
            onClick={() => {
              setError(null);
              setFiled(null);
              setFiling(item);
              toTop();
            }}
            type="button"
          >
            File a report
          </button>
        ) : null}
        {COMMENT_FIND_MOVES[item.status].map((to) =>
          to === "new" ? null : (
            <button
              className={to === "following_up" ? phxButtonPrimaryClassName : phxButtonGhostClassName}
              disabled={busyId !== null}
              key={to}
              onClick={() => void decide(item, to)}
              type="button"
            >
              {busyId === item.id ? "Saving" : COMMENT_FIND_ACTION_LABELS[to]}
            </button>
          ),
        )}
      </span>
    );
  }

  return (
    <section className={`mb-6 min-w-0 scroll-mt-20 ${phxFormPanelClassName}`} id="visit-comments" ref={section}>
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3">
        <MessageSquareText aria-hidden="true" className="h-4 w-4 shrink-0 text-orange-600" />
        <h2 className="text-sm font-black text-slate-900">Side effects in visit comments</h2>
        {initial ? <span className="text-xs font-semibold text-slate-500">{open.length + notListed} open</span> : null}
      </header>
      <p className="px-4 pt-3 text-xs leading-relaxed text-slate-600">
        Comments written after a visit that may describe a side effect. Read each one, then follow it up or mark it as
        not a side effect. Once the customer has told you more, file the report from the comment. The person who wrote
        it is not told. Every decision is logged.
        {notListed > 0 ? ` The newest ${open.length} are listed; the others show as you decide and reload.` : ""}
      </p>
      {error ? (
        <p className={`mx-4 mt-3 ${phxFormErrorClassName}`} role="alert">
          {error}
        </p>
      ) : null}
      {filed ? (
        <p className="mx-4 mt-3 border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800" role="status">
          Report {filed.reportNumber} is filed{" "}
          {ownPage ? <>and is on your <Link className="underline" href="/employee-portals/report-it">Report It desk</Link>.</> : "and is in the open reports above."}
          {filed.commentDone ? "" : " Its comment is still on this list: close it without a report, because it already has one."}
        </p>
      ) : null}

      <div className="@container p-4">
        {filing ? (
          <>
            <div className="mb-4 border border-slate-200 bg-slate-50 px-3 py-3">
              <CommentWhere item={filing} />
              <span className="mt-1 block text-xs text-slate-700">{filing.products.join(" · ") || "Products not recorded"}</span>
              <span className="my-2 block break-words text-sm text-slate-900">
                <CommentQuote text={filing.quote} />
              </span>
              <button className={phxButtonGhostClassName} onClick={() => setFiling(null)} type="button">
                Cancel this report
              </button>
            </div>
            <ReportItForm comment={{ findId: filing.id, words: commentAsReportText(filing) }} key={filing.id} onFiled={handleFiled} />
          </>
        ) : !initial ? (
          <p className="border border-slate-200 px-3 py-6 text-center text-sm font-semibold text-slate-500">
            The visit comments could not be read. Reload the page to try again.
          </p>
        ) : open.length === 0 ? (
          <p className="border border-slate-200 px-3 py-6 text-center text-sm font-semibold text-slate-500">
            Nothing to decide. New comments are read every hour.
          </p>
        ) : (
          <>
            <table className="hidden w-full table-fixed border-collapse border border-slate-200 text-sm @3xl:table">
              <colgroup>
                <col className="w-[22%]" />
                <col className="w-[18%]" />
                <col className="w-[36%]" />
                <col className="w-[24%]" />
              </colgroup>
              <thead>
                <tr className="bg-slate-900 text-left text-phx-xs font-black uppercase tracking-wide text-white">
                  <th className="px-3 py-2.5">Customer · Visit</th>
                  <th className="px-3 py-2.5">Products on the visit</th>
                  <th className="px-3 py-2.5">What was written</th>
                  <th className="px-3 py-2.5">Your decision</th>
                </tr>
              </thead>
              <tbody>
                {open.map((item) => (
                  <tr className="border-t border-slate-200 bg-white even:bg-slate-50" key={item.id}>
                    <td className="break-words px-3 py-2 align-top">
                      <CommentWhere item={item} />
                    </td>
                    <td className="break-words px-3 py-2 align-top text-xs text-slate-700">
                      {item.products.length === 0 ? "Not recorded" : null}
                      {item.products.map((product) => (
                        <span className="block" key={product}>
                          {product}
                        </span>
                      ))}
                    </td>
                    <td className="break-words px-3 py-2 align-top text-sm text-slate-900">
                      <CommentQuote text={item.quote} />
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Following item={item} />
                      {buttons(item)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="divide-y divide-slate-200 border border-slate-200 @3xl:hidden">
              {open.map((item) => (
                <li className="min-w-0 break-words bg-white px-3 py-3 even:bg-slate-50" key={item.id}>
                  <CommentWhere item={item} />
                  <span className="mt-1 block text-xs text-slate-700">{item.products.join(" · ") || "Products not recorded"}</span>
                  <span className="my-2 block text-sm text-slate-900">
                    <CommentQuote text={item.quote} />
                  </span>
                  <Following item={item} />
                  {buttons(item)}
                </li>
              ))}
            </ul>
          </>
        )}

        {!filing && initial && initial.taste.length > 0 ? (
          <details className="mt-4 border border-slate-200">
            <summary className="cursor-pointer px-3 py-2.5 text-xs font-bold text-slate-700">
              Taste complaints in the last 90 days: {initial.tasteTotal}
            </summary>
            <p className="border-t border-slate-200 px-3 pt-2 text-xs text-slate-500">
              For reading only.{initial.tasteTotal > initial.taste.length ? ` The newest ${initial.taste.length} are shown.` : ""}
            </p>
            <ul className="divide-y divide-orange-100 px-3">
              {initial.taste.map((item) => (
                <li className="min-w-0 break-words py-2.5" key={item.id}>
                  <CommentWhere item={item} />
                  <span className="mt-1 block text-xs text-slate-700">{item.products.join(" · ") || "Products not recorded"}</span>
                  <span className="mt-1 block text-sm text-slate-900">
                    <CommentQuote text={item.quote} />
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </section>
  );
}
