import Link from "next/link";

import { adminPanelDepthClassName } from "@/components/admin/admin-design-tokens";
import { cairoDateTime } from "@/lib/format/cairo-datetime";
import type { CheckerSays } from "@/lib/pharmacy-register/pair-checker";
import { CHECKER_ORDER, CHECKER_WORDS, companyName, registerHref, type RegisterDirectoryRow, type RegisterQuery, type RegisterQuestionCard, type RegisterQuestionCounts, type RegisterWitnessSource } from "@/lib/pharmacy-register/register-view";
import { cn } from "@/lib/utils";

const MARK_INK: Readonly<Record<CheckerSays, string>> = { one: "text-emerald-700", unclear: "text-amber-700", not_proven: "text-slate-600" };

/** The waiting pairs by what Phoenix's checker makes of them. Each count is a view of its own. */
export function PharmacyRegisterChecks({ counts, query }: { counts: RegisterQuestionCounts; query: RegisterQuery }) {
  const views: Array<{ says: CheckerSays | ""; label: string; count: number }> = [{ says: "", label: "All", count: counts.all }, ...CHECKER_ORDER.map((says) => ({ says, label: CHECKER_WORDS[says], count: counts[says] }))];
  return (
    <nav aria-label="Pairs by how sure Phoenix is" className="flex flex-wrap gap-2">
      {views.map(({ says, label, count }) => {
        const open = query.says === says;
        return (
          <Link
            aria-current={open ? "page" : undefined}
            className={cn("border px-3 py-2 text-phx-xs font-bold transition", open ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-slate-400")}
            href={registerHref(query, { says })}
            key={says}
          >
            {label} <span className="opacity-70">{count.toLocaleString("en-US")}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** What Phoenix makes of one pair: the checker's mark, and what the names and addresses say. */
export function PharmacyRegisterMark({ question: { mark, says, likelihood, reason } }: { question: RegisterQuestionCard }) {
  return (
    <p className="min-w-0 break-words text-xs font-semibold text-slate-500">
      <span className={cn("font-black", says ? MARK_INK[says] : "")}>{Math.floor((mark ?? likelihood) * 100)}% likely one pharmacy</span> · {reason}
    </p>
  );
}

function likeWords({ like }: RegisterDirectoryRow, { left, right }: RegisterQuestionCard): string {
  if (like.length === 2) return "Its address is like both";
  if (like.length === 0) return "";
  return `Its address is like the one of ${companyName((like[0] === "left" ? left : right).company)}`;
}

/**
 * What else speaks about a pair. Google finding no place in common is not said: it finds none for most pairs that are one
 * pharmacy too, and the mark already weighs it.
 */
export function PharmacyRegisterEvidence({ question }: { question: RegisterQuestionCard }) {
  const google = question.google === "same" ? "Google puts the two addresses at one place." : question.google === "near" ? "Google finds a place in common for the two addresses." : null;
  if (!google && question.directories.length === 0) return null;
  return (
    <ul className="space-y-1.5 border-t border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
      {google ? <li className="font-bold text-slate-900">{google}</li> : null}
      {question.directories.map((row) => (
        <li key={`${row.list}|${row.name}|${row.where}`}>
          <p>
            <span className="font-bold text-slate-900">{row.list}</span>
            {likeWords(row, question) ? ` · ${likeWords(row, question)}` : ""}
          </p>
          <p className="break-words text-left" dir="auto">
            {row.name}
          </p>
          <p className="break-words text-left" dir="auto">
            {row.where}
          </p>
        </li>
      ))}
    </ul>
  );
}

const lastRead = ({ readAt, note }: RegisterWitnessSource) => note ?? (readAt ? cairoDateTime(readAt) : "Not read yet");

/** The nine sources behind the marks. Closed until asked for: a table on a desktop, a list on a phone. */
export function PharmacyRegisterSources({ sources }: { sources: RegisterWitnessSource[] }) {
  return (
    <details className={cn("border border-slate-200 bg-white", adminPanelDepthClassName)}>
      <summary className="cursor-pointer px-3 py-2.5 text-sm font-black text-slate-900">What speaks about a pair: {sources.length} sources</summary>
      <p className="border-t border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-600">They sort this list and help you read it. Two of them can link: Phoenix&apos;s own checker, when it is at least 97% sure of a new pair, and the Drug Authority&apos;s own code. A pair already read and left open waits for you.</p>
      <table className="hidden w-full table-fixed border-collapse text-left text-xs lg:table">
        <colgroup>
          <col className="w-[24%]" />
          <col className="w-[40%]" />
          <col className="w-[16%]" />
          <col className="w-[20%]" />
        </colgroup>
        <thead className="border-t border-slate-200 bg-slate-50 text-phx-2xs font-black uppercase tracking-[0.12em] text-slate-600">
          <tr>
            <th className="px-3 py-2" scope="col">Source</th>
            <th className="px-3 py-2" scope="col">What it says</th>
            <th className="px-3 py-2" scope="col">Holds</th>
            <th className="px-3 py-2" scope="col">Last read</th>
          </tr>
        </thead>
        <tbody>
          {sources.map((source) => (
            <tr className="border-t border-slate-200 align-top" key={source.title}>
              <td className="break-words px-3 py-2 font-bold text-slate-900">{source.title}</td>
              <td className="break-words px-3 py-2 text-slate-600">{source.says}</td>
              <td className="break-words px-3 py-2 font-semibold tabular-nums text-slate-900">{source.holds}</td>
              <td className="break-words px-3 py-2 text-slate-600">{lastRead(source)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-slate-200 border-t border-slate-200 text-xs lg:hidden">
        {sources.map((source) => (
          <li className="space-y-0.5 px-3 py-2.5 text-slate-600" key={source.title}>
            <p className="font-bold text-slate-900">{source.title}</p>
            <p>{source.says}</p>
            <p>
              <span className="font-semibold text-slate-900">{source.holds}</span> · {lastRead(source)}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}
