import { ClipboardCheck } from "lucide-react";

import { CommentQuote, CommentWhere, ReportItCommentFinds } from "@/components/report-it/report-it-comment-finds";
import { phxFormPanelClassName } from "@/components/ui/form-tokens";
import { cairoDate } from "@/lib/format/cairo-datetime";
import type { CommentFindsView, DecidedCommentFind, DecidedCommentFindsView } from "@/lib/report-it/comment-find-status";
import { cn } from "@/lib/utils";

function Tile({ label, value }: { label: string; value: number | null }) {
  return (
    <div className={cn(phxFormPanelClassName, "px-4 py-3")}>
      <p className="text-xs font-semibold text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-black tabular-nums text-slate-900">{value ?? "Not read"}</p>
    </div>
  );
}

function Decision({ item }: { item: DecidedCommentFind }) {
  const said = item.status === "not_side_effect"
    ? "Not a side effect"
    : item.reportNumber
      ? `Report ${item.reportNumber} filed`
      : "Closed without a report";
  const by = [item.decidedBy, item.decidedAt ? cairoDate(item.decidedAt) : null].filter(Boolean).join(" · ");
  return (
    <>
      <span className={`block text-xs font-bold ${item.reportNumber ? "text-emerald-700" : "text-slate-800"}`}>{said}</span>
      {by ? <span className="mt-0.5 block text-xs text-slate-500">{by}</span> : null}
    </>
  );
}

/** Every case, wherever it stands: how many wait, the ones to decide, and what was decided on the others. */
export function VisitSideEffectsView({ decided, finds }: { decided: DecidedCommentFindsView | null; finds: CommentFindsView | null }) {
  const following = finds ? finds.open.filter((item) => item.status === "following_up").length : null;
  return (
    <>
      <div className="phx-tiles-3up mb-4 gap-3 [--tile-gap:0.75rem] [--tile-min:7rem]">
        <Tile label="Waiting for you" value={finds && following !== null ? finds.openTotal - following : null} />
        <Tile label="Being followed up" value={following} />
        <Tile label="Decided" value={decided ? decided.total : null} />
      </div>
      <ReportItCommentFinds initial={finds} ownPage />
      <section className={cn(phxFormPanelClassName, "min-w-0")} id="decided">
        <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3">
          <ClipboardCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-orange-600" />
          <h2 className="text-sm font-black text-slate-900">Decided</h2>
          {decided && decided.total > decided.items.length ? (
            <span className="text-xs font-semibold text-slate-500">the newest {decided.items.length} of {decided.total}</span>
          ) : null}
        </header>
        <div className="@container p-4">
          {!decided || decided.items.length === 0 ? (
            <p className="border border-slate-200 px-3 py-6 text-center text-sm font-semibold text-slate-500">
              {decided ? "Nothing decided yet." : "The decided comments could not be read. Reload the page to try again."}
            </p>
          ) : (
            <>
              <table className="hidden w-full table-fixed border-collapse border border-slate-200 text-sm @3xl:table">
                <colgroup>
                  <col className="w-[24%]" />
                  <col className="w-[50%]" />
                  <col className="w-[26%]" />
                </colgroup>
                <thead>
                  <tr className="bg-slate-900 text-left text-phx-xs font-black uppercase tracking-wide text-white">
                    <th className="px-3 py-2.5">Customer · Visit</th>
                    <th className="px-3 py-2.5">What was written</th>
                    <th className="px-3 py-2.5">Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {decided.items.map((item) => (
                    <tr className="border-t border-slate-200 bg-white even:bg-slate-50" key={item.id}>
                      <td className="break-words px-3 py-2 align-top"><CommentWhere item={item} /></td>
                      <td className="break-words px-3 py-2 align-top text-sm text-slate-900"><CommentQuote text={item.quote} /></td>
                      <td className="break-words px-3 py-2 align-top"><Decision item={item} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="divide-y divide-slate-200 border border-slate-200 @3xl:hidden">
                {decided.items.map((item) => (
                  <li className="min-w-0 break-words bg-white px-3 py-3 even:bg-slate-50" key={item.id}>
                    <CommentWhere item={item} />
                    <span className="my-2 block text-sm text-slate-900"><CommentQuote text={item.quote} /></span>
                    <Decision item={item} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </>
  );
}
