"use client";

import { useState } from "react";
import { MessageSquareText } from "lucide-react";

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
  type CommentFindItem,
  type CommentFindStatus,
  type CommentFindsView,
} from "@/lib/report-it/comment-find-status";

/** The rep's own words. Arabic and English share a comment, so each part takes its own direction. */
function Quote({ text }: { text: string }) {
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

function Where({ item }: { item: CommentFindItem }) {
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
 * second button is for. Desktop reads a table, a phone reads cards; nothing scrolls sideways.
 */
export function ReportItCommentFinds({ initial }: { initial: CommentFindsView | null }) {
  const [open, setOpen] = useState<CommentFindItem[]>(initial?.open ?? []);
  const notListed = initial ? initial.openTotal - initial.open.length : 0;
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(item: CommentFindItem, to: CommentFindStatus) {
    setBusyId(item.id);
    setError(null);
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
    } catch {
      setError("The decision was not saved. Check the connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  function buttons(item: CommentFindItem) {
    return (
      <span className="flex flex-wrap gap-2">
        {COMMENT_FIND_MOVES[item.status].map((to) =>
          to === "new" ? null : (
            <button
              className={to === "not_side_effect" ? phxButtonGhostClassName : phxButtonPrimaryClassName}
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
    <section className={`mb-6 min-w-0 ${phxFormPanelClassName}`} id="visit-comments">
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3">
        <MessageSquareText aria-hidden="true" className="h-4 w-4 shrink-0 text-orange-600" />
        <h2 className="text-sm font-black text-slate-900">Side effects in visit comments</h2>
        {initial ? <span className="text-xs font-semibold text-slate-500">{open.length + notListed} open</span> : null}
      </header>
      <p className="px-4 pt-3 text-xs leading-relaxed text-slate-600">
        Comments written after a visit that may describe a side effect. Read each one, then follow it up or mark it as
        not a side effect. The person who wrote it is not told. Every decision is logged.
        {notListed > 0 ? ` The newest ${initial?.open.length} are listed; the others show as you decide and reload.` : ""}
      </p>
      {error ? (
        <p className={`mx-4 mt-3 ${phxFormErrorClassName}`} role="alert">
          {error}
        </p>
      ) : null}

      <div className="@container p-4">
        {!initial ? (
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
                  <tr className="border-t border-orange-100 bg-white" key={item.id}>
                    <td className="break-words px-3 py-2 align-top">
                      <Where item={item} />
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
                      <Quote text={item.quote} />
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Following item={item} />
                      {buttons(item)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="divide-y divide-orange-100 border border-slate-200 @3xl:hidden">
              {open.map((item) => (
                <li className="min-w-0 break-words bg-white px-3 py-3" key={item.id}>
                  <Where item={item} />
                  <span className="mt-1 block text-xs text-slate-700">{item.products.join(" · ") || "Products not recorded"}</span>
                  <span className="my-2 block text-sm text-slate-900">
                    <Quote text={item.quote} />
                  </span>
                  <Following item={item} />
                  {buttons(item)}
                </li>
              ))}
            </ul>
          </>
        )}

        {initial && initial.taste.length > 0 ? (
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
                  <Where item={item} />
                  <span className="mt-1 block text-xs text-slate-700">{item.products.join(" · ") || "Products not recorded"}</span>
                  <span className="mt-1 block text-sm text-slate-900">
                    <Quote text={item.quote} />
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
